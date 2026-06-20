import * as ort from 'onnxruntime-node';
import type { FaceBox } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import {
  alignFaceToNchw,
  type FaceLandmarks5,
} from './faceAlignment';
import {
  auraFaceModelPath,
  downloadAuraFaceModels,
  isAuraFaceModelPresent,
  AURAFACE_MODELS,
  type DownloadProgressCallback,
} from './auraFaceDownload';
import type { DecodedImage } from './imageDecode';
import { onnxInferenceSemaphore } from '../semaphore';

const SCRFD_INPUT = 640;
const SCRFD_STRIDES = [8, 16, 32];
const SCRFD_FMC = 3;
const SCRFD_NUM_ANCHORS = 2;
const SCRFD_DET_THRESH = 0.5;
const SCRFD_NMS_THRESH = 0.4;

export interface ScrfdDetection {
  box: { x1: number; y1: number; x2: number; y2: number };
  score: number;
  landmarks: FaceLandmarks5;
}

let detSession: ort.InferenceSession | null = null;
let recSession: ort.InferenceSession | null = null;
let loadPromise: Promise<void> | null = null;
const anchorCache = new Map<string, [number, number][]>();

function distance2bbox(
  points: [number, number][],
  distances: Float32Array,
  stride: number,
): number[][] {
  const boxes: number[][] = [];
  const count = points.length;
  for (let i = 0; i < count; i++) {
    const px = points[i][0];
    const py = points[i][1];
    const o = i * 4;
    boxes.push([
      px - distances[o] * stride,
      py - distances[o + 1] * stride,
      px + distances[o + 2] * stride,
      py + distances[o + 3] * stride,
    ]);
  }
  return boxes;
}

function distance2kps(
  points: [number, number][],
  distances: Float32Array,
  stride: number,
): number[][] {
  const kpss: number[][] = [];
  const count = points.length;
  for (let i = 0; i < count; i++) {
    const px = points[i][0];
    const py = points[i][1];
    const kps: number[] = [];
    const o = i * 10;
    for (let k = 0; k < 5; k++) {
      kps.push(px + distances[o + k * 2] * stride);
      kps.push(py + distances[o + k * 2 + 1] * stride);
    }
    kpss.push(kps);
  }
  return kpss;
}

function getAnchorCenters(height: number, width: number, stride: number): [number, number][] {
  const key = `${height}x${width}x${stride}`;
  const cached = anchorCache.get(key);
  if (cached) return cached;
  const centers: [number, number][] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let a = 0; a < SCRFD_NUM_ANCHORS; a++) {
        centers.push([x * stride, y * stride]);
      }
    }
  }
  anchorCache.set(key, centers);
  return centers;
}

function nms(dets: ScrfdDetection[], thresh: number): ScrfdDetection[] {
  if (dets.length === 0) return [];
  const sorted = [...dets].sort((a, b) => b.score - a.score);
  const kept: ScrfdDetection[] = [];
  const suppressed = new Set<number>();

  const area = (d: ScrfdDetection) => {
    const w = Math.max(0, d.box.x2 - d.box.x1);
    const h = Math.max(0, d.box.y2 - d.box.y1);
    return w * h;
  };

  const iou = (a: ScrfdDetection, b: ScrfdDetection) => {
    const xx1 = Math.max(a.box.x1, b.box.x1);
    const yy1 = Math.max(a.box.y1, b.box.y1);
    const xx2 = Math.min(a.box.x2, b.box.x2);
    const yy2 = Math.min(a.box.y2, b.box.y2);
    const w = Math.max(0, xx2 - xx1);
    const h = Math.max(0, yy2 - yy1);
    const inter = w * h;
    const union = area(a) + area(b) - inter;
    if (!Number.isFinite(union) || union <= 0) return 1;
    return inter / union;
  };

  for (let i = 0; i < sorted.length; i++) {
    if (suppressed.has(i)) continue;
    kept.push(sorted[i]);
    for (let j = i + 1; j < sorted.length; j++) {
      if (suppressed.has(j)) continue;
      if (iou(sorted[i], sorted[j]) > thresh) suppressed.add(j);
    }
  }
  return kept;
}

function preprocessScrfd(decoded: DecodedImage): {
  blob: Float32Array;
  detScale: number;
  padW: number;
  padH: number;
} {
  const { width, height, data } = decoded;
  const imRatio = height / width;
  const modelRatio = 1;
  let newWidth: number;
  let newHeight: number;
  if (imRatio > modelRatio) {
    newHeight = SCRFD_INPUT;
    newWidth = Math.round(newHeight / imRatio);
  } else {
    newWidth = SCRFD_INPUT;
    newHeight = Math.round(newWidth * imRatio);
  }
  const detScale = newHeight / height;
  const blob = new Float32Array(3 * SCRFD_INPUT * SCRFD_INPUT);
  blob.fill(0);

  for (let y = 0; y < newHeight; y++) {
    for (let x = 0; x < newWidth; x++) {
      const srcX = Math.min(width - 1, Math.round(x / detScale));
      const srcY = Math.min(height - 1, Math.round(y / detScale));
      const srcIdx = (srcY * width + srcX) * 4;
      const r = data[srcIdx + 2];
      const g = data[srcIdx + 1];
      const b = data[srcIdx];
      const dstOffset = y * SCRFD_INPUT + x;
      blob[dstOffset] = (r - 127.5) / 128;
      blob[SCRFD_INPUT * SCRFD_INPUT + dstOffset] = (g - 127.5) / 128;
      blob[2 * SCRFD_INPUT * SCRFD_INPUT + dstOffset] = (b - 127.5) / 128;
    }
  }

  return { blob, detScale, padW: newWidth, padH: newHeight };
}

async function runScrfd(decoded: DecodedImage): Promise<ScrfdDetection[]> {
  if (!detSession) throw new Error('SCRFD model not loaded');
  const { blob, detScale } = preprocessScrfd(decoded);
  const inputName = detSession.inputNames[0];
  const input = new ort.Tensor('float32', blob, [1, 3, SCRFD_INPUT, SCRFD_INPUT]);
  const session = detSession;
  const outputs = await onnxInferenceSemaphore.acquire(() => session.run({ [inputName]: input }));
  const outputNames = detSession.outputNames;

  const byStride = (kind: string, stride: number): Float32Array | null => {
    const suffix = String(stride);
    const match = outputNames.find(
      (n) => n.toLowerCase().includes(kind) && (n.includes(suffix) || n.endsWith(`_${suffix}`)),
    );
    if (match) return outputs[match].data as Float32Array;
    return null;
  };

  const detections: ScrfdDetection[] = [];

  for (let idx = 0; idx < SCRFD_STRIDES.length; idx++) {
    const stride = SCRFD_STRIDES[idx];
    const scores =
      byStride('score', stride) ?? (outputs[outputNames[idx]]?.data as Float32Array | undefined);
    const bboxPreds =
      byStride('bbox', stride) ??
      (outputs[outputNames[idx + SCRFD_FMC]]?.data as Float32Array | undefined);
    const kpsPreds =
      byStride('kps', stride) ??
      (outputs[outputNames[idx + SCRFD_FMC * 2]]?.data as Float32Array | undefined);

    if (!scores || !bboxPreds || !kpsPreds) continue;

    const gridH = SCRFD_INPUT / stride;
    const gridW = SCRFD_INPUT / stride;
    const centers = getAnchorCenters(gridH, gridW, stride);
    const boxes = distance2bbox(centers, bboxPreds, stride);
    const kpss = distance2kps(centers, kpsPreds, stride);

    for (let i = 0; i < centers.length; i++) {
      const score = scores[i];
      if (score < SCRFD_DET_THRESH) continue;
      const box = boxes[i];
      const kps = kpss[i];
      const landmarks: FaceLandmarks5 = [];
      for (let k = 0; k < 5; k++) {
        landmarks.push([kps[k * 2] / detScale, kps[k * 2 + 1] / detScale]);
      }
      detections.push({
        box: {
          x1: box[0] / detScale,
          y1: box[1] / detScale,
          x2: box[2] / detScale,
          y2: box[3] / detScale,
        },
        score,
        landmarks,
      });
    }
  }

  return nms(detections, SCRFD_NMS_THRESH).filter((det) => {
    const w = det.box.x2 - det.box.x1;
    const h = det.box.y2 - det.box.y1;
    return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0;
  });
}

export function l2Normalize(vec: number[]): number[] {
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

async function runRecognition(decoded: DecodedImage, landmarks: FaceLandmarks5): Promise<number[]> {
  if (!recSession) throw new Error('Recognition model not loaded');
  const nchw = alignFaceToNchw(decoded, landmarks);
  const inputName = recSession.inputNames[0];
  const input = new ort.Tensor('float32', nchw, [1, 3, 112, 112]);
  const session = recSession;
  const outputs = await onnxInferenceSemaphore.acquire(() => session.run({ [inputName]: input }));
  const raw = outputs[recSession.outputNames[0]].data as Float32Array;
  return l2Normalize([...raw]);
}

function detToFaceBox(det: ScrfdDetection, imgW: number, imgH: number): FaceBox {
  return {
    x: Math.max(0, det.box.x1 / imgW),
    y: Math.max(0, det.box.y1 / imgH),
    w: Math.min(1, (det.box.x2 - det.box.x1) / imgW),
    h: Math.min(1, (det.box.y2 - det.box.y1) / imgH),
  };
}

export interface AuraFaceDetected {
  box: FaceBox;
  embedding: number[];
  confidence: number;
  landmarks: FaceLandmarks5;
}

export async function auraFaceDetectScores(
  decoded: DecodedImage,
): Promise<{ count: number; score: number; maxConfidence: number }> {
  await ensureAuraFaceModels();
  const dets = await runScrfd(decoded);
  if (dets.length === 0) return { count: 0, score: 0, maxConfidence: 0 };
  const avg = dets.reduce((sum, d) => sum + d.score, 0) / dets.length;
  const maxConfidence = Math.max(...dets.map((d) => d.score));
  return { count: dets.length, score: dets.length * avg, maxConfidence };
}

export async function auraFaceDetectAndEmbed(decoded: DecodedImage): Promise<AuraFaceDetected[]> {
  await ensureAuraFaceModels();
  const dets = await runScrfd(decoded);
  const results: AuraFaceDetected[] = [];
  for (const det of dets) {
    const embedding = await runRecognition(decoded, det.landmarks);
    results.push({
      box: detToFaceBox(det, decoded.width, decoded.height),
      embedding,
      confidence: det.score,
      landmarks: det.landmarks,
    });
  }
  return results;
}

export async function auraFaceDetectOnly(
  decoded: DecodedImage,
): Promise<{ box: FaceBox; confidence: number }[]> {
  await ensureAuraFaceModels(undefined, { embed: false });
  const dets = await runScrfd(decoded);
  return dets.map((det) => ({
    box: detToFaceBox(det, decoded.width, decoded.height),
    confidence: det.score,
  }));
}

/** Embed a user-drawn box by running SCRFD on full image and picking best overlap, or center crop. */
export async function auraFaceEmbedRegion(
  decoded: DecodedImage,
  box: FaceBox,
): Promise<{ embedding: number[]; confidence: number }> {
  await ensureAuraFaceModels();
  const dets = await runScrfd(decoded);
  const targetCx = (box.x + box.w / 2) * decoded.width;
  const targetCy = (box.y + box.h / 2) * decoded.height;

  let best: ScrfdDetection | null = null;
  let bestOverlap = 0;
  for (const det of dets) {
    const nx = det.box.x1 / decoded.width;
    const ny = det.box.y1 / decoded.height;
    const nw = (det.box.x2 - det.box.x1) / decoded.width;
    const nh = (det.box.y2 - det.box.y1) / decoded.height;
    const overlap =
      Math.max(0, Math.min(box.x + box.w, nx + nw) - Math.max(box.x, nx)) *
      Math.max(0, Math.min(box.y + box.h, ny + nh) - Math.max(box.y, ny));
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = det;
    }
  }

  if (best && bestOverlap > 0) {
    const embedding = await runRecognition(decoded, best.landmarks);
    return { embedding, confidence: best.score };
  }

  if (dets.length === 1) {
    const embedding = await runRecognition(decoded, dets[0].landmarks);
    return { embedding, confidence: dets[0].score };
  }

  const cx = targetCx;
  const cy = targetCy;
  const halfW = (box.w * decoded.width) / 2;
  const halfH = (box.h * decoded.height) / 2;
  const syntheticLandmarks: FaceLandmarks5 = [
    [cx - halfW * 0.4, cy - halfH * 0.3],
    [cx + halfW * 0.4, cy - halfH * 0.3],
    [cx, cy + halfH * 0.1],
    [cx - halfW * 0.3, cy + halfH * 0.5],
    [cx + halfW * 0.3, cy + halfH * 0.5],
  ];
  const embedding = await runRecognition(decoded, syntheticLandmarks);
  return { embedding, confidence: 0.5 };
}

export async function ensureAuraFaceModels(
  onProgress?: DownloadProgressCallback,
  options?: { embed?: boolean },
): Promise<void> {
  const embed = options?.embed !== false;
  const required = AURAFACE_MODELS.filter((m) => m.expectedBytes > 0);
  const missing = required.some((m) => !isAuraFaceModelPresent(m));
  if (missing) {
    await downloadAuraFaceModels(onProgress);
  }

  if (detSession && (!embed || recSession)) return;

  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const opts: ort.InferenceSession.SessionOptions = {
      executionProviders: ['cpu'],
      graphOptimizationLevel: 'all',
    };
    if (!detSession) {
      const detPath = auraFaceModelPath('scrfd_10g_bnkps.onnx');
      detSession = await ort.InferenceSession.create(detPath, opts);
    }
    if (embed && !recSession) {
      const recPath = auraFaceModelPath('glintr100.onnx');
      recSession = await ort.InferenceSession.create(recPath, opts);
    }
  })();

  try {
    await loadPromise;
  } finally {
    loadPromise = null;
  }
}

export function resetAuraFaceModels(): void {
  detSession = null;
  recSession = null;
  loadPromise = null;
  anchorCache.clear();
}

export { CURRENT_EMBEDDING_VERSION };
