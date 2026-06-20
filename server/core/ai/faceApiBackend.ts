import { createRequire } from 'module';
import * as fs from 'fs';
import * as path from 'path';
import type { FaceBox } from '../../../src/shared/types';
import { FACE_API_EMBEDDING_VERSION } from '../../../src/shared/types';
import { l2Normalize } from './personMatching';
import type { DownloadProgressCallback } from './auraFaceDownload';
import { decodeImageForAnalysis, type DecodedImage } from './imageDecode';

const requireMod = createRequire(require.resolve('@vladmandic/face-api'));

let modelsLoaded = false;
let recognitionLoaded = false;
let loadPromise: Promise<void> | null = null;

function resolveFaceApiModelDir(): string {
  const bundled = path.join(__dirname, 'models', 'face-api');
  if (fs.existsSync(bundled)) return bundled;
  const resourcesBundled =
    typeof process.resourcesPath === 'string'
      ? path.join(process.resourcesPath, 'models', 'face-api')
      : '';
  if (resourcesBundled && fs.existsSync(resourcesBundled)) return resourcesBundled;
  try {
    const pkgPath = requireMod.resolve('@vladmandic/face-api/package.json');
    const pkgModels = path.join(path.dirname(pkgPath), 'model');
    if (fs.existsSync(pkgModels)) return pkgModels;
  } catch {
    /* ignore */
  }
  return bundled;
}

export function isFaceApiReady(): boolean {
  const dir = resolveFaceApiModelDir();
  return fs.existsSync(path.join(dir, 'ssd_mobilenetv1_model-weights_manifest.json'));
}

export async function ensureFaceApiModels(
  onProgress?: DownloadProgressCallback,
  options?: { embed?: boolean },
): Promise<void> {
  const embed = options?.embed !== false;
  if (modelsLoaded && (!embed || recognitionLoaded) && isFaceApiReady()) {
    onProgress?.('Face models ready', 1, 1);
    return;
  }
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    onProgress?.('Loading face-api models', 0, 1);
    if (!isFaceApiReady()) {
      throw new Error(
        'Essential face models not found. Reinstall the app or ensure @vladmandic/face-api models are present.',
      );
    }
    const faceapi = requireMod('@vladmandic/face-api') as typeof import('@vladmandic/face-api');
    const { Canvas, Image, ImageData } = requireMod('canvas') as typeof import('canvas');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    faceapi.env.monkeyPatch({ Canvas: Canvas as any, Image: Image as any, ImageData: ImageData as any });

    const modelDir = resolveFaceApiModelDir();
    if (!modelsLoaded) {
      await faceapi.nets.ssdMobilenetv1.loadFromDisk(modelDir);
      modelsLoaded = true;
    }
    if (embed && !recognitionLoaded) {
      await faceapi.nets.faceLandmark68TinyNet.loadFromDisk(modelDir);
      await faceapi.nets.faceRecognitionNet.loadFromDisk(modelDir);
      recognitionLoaded = true;
    }
    onProgress?.('Face models ready', 1, 1);
  })();

  try {
    await loadPromise;
  } catch (err) {
    loadPromise = null;
    throw err;
  }
}

function toFaceBox(
  det: { box: { x: number; y: number; width: number; height: number } },
  imgW: number,
  imgH: number,
): FaceBox {
  const x = Math.max(0, Math.min(1, det.box.x / imgW));
  const y = Math.max(0, Math.min(1, det.box.y / imgH));
  const w = Math.max(0, Math.min(1 - x, det.box.width / imgW));
  const h = Math.max(0, Math.min(1 - y, det.box.height / imgH));
  return { x, y, w, h };
}

export async function faceApiDetectScoresFromDecoded(
  decoded: DecodedImage,
): Promise<{ count: number; score: number; maxConfidence: number }> {
  await ensureFaceApiModels();

  const faceapi = requireMod('@vladmandic/face-api') as typeof import('@vladmandic/face-api');
  const { Canvas } = requireMod('canvas') as typeof import('canvas');
  const canvas = new Canvas(decoded.width, decoded.height);
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(decoded.width, decoded.height);
  imgData.data.set(decoded.data);
  ctx.putImageData(imgData, 0, 0);

  const detections = await faceapi.detectAllFaces(
    canvas as unknown as HTMLCanvasElement,
    new faceapi.SsdMobilenetv1Options({ minConfidence: 0.3 }),
  );

  if (detections.length === 0) return { count: 0, score: 0, maxConfidence: 0 };
  const avg = detections.reduce((sum, d) => sum + d.score, 0) / detections.length;
  const maxConfidence = Math.max(...detections.map((d) => d.score));
  return { count: detections.length, score: detections.length * avg, maxConfidence };
}

export async function faceApiDetectOnlyFromDecoded(
  decoded: DecodedImage,
): Promise<{ box: FaceBox; confidence: number }[]> {
  await ensureFaceApiModels(undefined, { embed: false });

  const faceapi = requireMod('@vladmandic/face-api') as typeof import('@vladmandic/face-api');
  const { Canvas } = requireMod('canvas') as typeof import('canvas');
  const canvas = new Canvas(decoded.width, decoded.height);
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(decoded.width, decoded.height);
  imgData.data.set(decoded.data);
  ctx.putImageData(imgData, 0, 0);

  const detections = await faceapi.detectAllFaces(
    canvas as unknown as HTMLCanvasElement,
    new faceapi.SsdMobilenetv1Options({ minConfidence: 0.3 }),
  );

  return detections.map((det) => ({
    box: toFaceBox(det, decoded.width, decoded.height),
    confidence: det.score,
  }));
}

export async function faceApiDetectAndEmbedFromDecoded(
  decoded: DecodedImage,
): Promise<{ box: FaceBox; embedding: number[]; confidence: number }[]> {
  await ensureFaceApiModels();

  const faceapi = requireMod('@vladmandic/face-api') as typeof import('@vladmandic/face-api');
  const { Canvas } = requireMod('canvas') as typeof import('canvas');
  const canvas = new Canvas(decoded.width, decoded.height);
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(decoded.width, decoded.height);
  imgData.data.set(decoded.data);
  ctx.putImageData(imgData, 0, 0);

  const detections = await faceapi
    .detectAllFaces(canvas as unknown as HTMLCanvasElement)
    .withFaceLandmarks(true)
    .withFaceDescriptors();

  return detections.map((det) => ({
    box: toFaceBox(det.detection, decoded.width, decoded.height),
    embedding: l2Normalize(Array.from(det.descriptor)),
    confidence: det.detection.score,
  }));
}

export async function faceApiDetectAndEmbed(
  filePath: string,
  photoId: string,
): Promise<{ box: FaceBox; embedding: number[]; confidence: number }[]> {
  await ensureFaceApiModels();

  const decoded = await decodeImageForAnalysis(filePath, photoId);
  if (!decoded) return [];
  return faceApiDetectAndEmbedFromDecoded(decoded);
}

export async function faceApiEmbedRegion(
  filePath: string,
  photoId: string,
  box: FaceBox,
  mediaKind: import('../../../src/shared/types').MediaKind = 'photo',
): Promise<{ embedding: number[]; confidence: number }> {
  await ensureFaceApiModels();
  const { decodeVideoPosterFrame } = await import('./videoFrameDecode');
  const decoded =
    mediaKind === 'video'
      ? await decodeVideoPosterFrame(filePath)
      : await decodeImageForAnalysis(filePath, photoId);
  if (!decoded) throw new Error('Cannot decode image for face tagging.');

  const faceapi = requireMod('@vladmandic/face-api') as typeof import('@vladmandic/face-api');
  const { Canvas } = requireMod('canvas') as typeof import('canvas');
  const canvas = new Canvas(decoded.width, decoded.height);
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(decoded.width, decoded.height);
      imgData.data.set(decoded.data);
  ctx.putImageData(imgData, 0, 0);

  const px = box.x * decoded.width;
  const py = box.y * decoded.height;
  const pw = box.w * decoded.width;
  const ph = box.h * decoded.height;
  const rect = new faceapi.Rect(px, py, pw, ph);
  const det = await faceapi
    .detectSingleFace(
      canvas as unknown as HTMLCanvasElement,
      new faceapi.SsdMobilenetv1Options({ minConfidence: 0.3 }),
    )
    .withFaceLandmarks(true)
    .withFaceDescriptor();

  if (det?.descriptor) {
    return {
      embedding: l2Normalize(Array.from(det.descriptor)),
      confidence: det.detection.score,
    };
  }

  const crop = await faceapi.extractFaces(canvas as unknown as HTMLCanvasElement, [rect]);
  if (crop.length === 0) throw new Error('Could not compute face embedding for this region.');
  const desc = await faceapi.computeFaceDescriptor(crop[0] as unknown as HTMLCanvasElement);
  return { embedding: l2Normalize(Array.from(desc as Float32Array)), confidence: 0.5 };
}

export { FACE_API_EMBEDDING_VERSION };
