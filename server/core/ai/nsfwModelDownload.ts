import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import { modelsDir } from '../paths';
import { createThrottledDownloadProgress } from '../progressReporting';

const HF_BASE = 'https://huggingface.co/AdamCodd/vit-base-nsfw-detector/resolve/main';

/** Public ViT NSFW classifier (transformers.js ONNX). Xenova/Falconsai-nsfw_image_detection is HF-blocked (401). */
export const NSFW_MODEL_ID = 'AdamCodd/vit-base-nsfw-detector';

export interface NsfwModelFileSpec {
  relativePath: string;
  /** Hugging Face path when it differs from the on-disk layout (e.g. quantized ONNX saved as model.onnx). */
  hfPath?: string;
  /** When set, file must be at least this many bytes. */
  minBytes?: number;
}

export const NSFW_MODEL_FILES: NsfwModelFileSpec[] = [
  { relativePath: 'config.json' },
  { relativePath: 'preprocessor_config.json' },
  { relativePath: 'onnx/model.onnx', hfPath: 'onnx/model_quantized.onnx', minBytes: 80_000_000 },
];

export type DownloadProgressCallback = (label: string, done: number, total: number) => void;

function nsfwModelRepoDir(): string {
  const [org, name] = NSFW_MODEL_ID.split('/');
  return path.join(modelsDir(), 'nsfw', org, name);
}

export function nsfwModelsDir(): string {
  fs.mkdirSync(nsfwModelRepoDir(), { recursive: true });
  return path.join(modelsDir(), 'nsfw');
}

export function nsfwModelFilePath(relativePath: string): string {
  return path.join(nsfwModelRepoDir(), relativePath);
}

export function isNsfwModelFilePresent(spec: NsfwModelFileSpec): boolean {
  const filePath = nsfwModelFilePath(spec.relativePath);
  if (!fs.existsSync(filePath)) return false;
  if (spec.minBytes === undefined) return true;
  const stat = fs.statSync(filePath);
  return stat.size >= spec.minBytes;
}

export function isNsfwModelPresent(): boolean {
  return NSFW_MODEL_FILES.every((spec) => isNsfwModelFilePresent(spec));
}

export async function downloadNsfwModels(onProgress?: DownloadProgressCallback): Promise<void> {
  const report = onProgress ? createThrottledDownloadProgress(onProgress) : undefined;
  const missing = NSFW_MODEL_FILES.filter((spec) => !isNsfwModelFilePresent(spec));
  if (missing.length === 0) return;

  let doneBytes = 0;
  const totalBytes = missing.length * 10_000_000 || 1;

  for (const spec of missing) {
    const dest = nsfwModelFilePath(spec.relativePath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.part`;
    const url = `${HF_BASE}/${spec.hfPath ?? spec.relativePath}`;

    report?.(`Downloading ${spec.relativePath}`, doneBytes, totalBytes);

    const response = await fetch(url);
    if (!response.ok || !response.body) {
      throw new Error(`Failed to download ${spec.relativePath}: HTTP ${response.status}`);
    }

    const contentLength = Number(response.headers.get('content-length') ?? 0);
    const nodeStream = Readable.fromWeb(response.body as import('stream/web').ReadableStream);
    const chunks: Buffer[] = [];
    let fileBytes = 0;

    for await (const chunk of nodeStream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(buf);
      fileBytes += buf.length;
      report?.(`Downloading ${spec.relativePath}`, doneBytes + fileBytes, totalBytes);
    }

    fs.writeFileSync(tmp, Buffer.concat(chunks));
    if (spec.minBytes !== undefined && fileBytes < spec.minBytes) {
      fs.unlinkSync(tmp);
      throw new Error(
        `Download size too small for ${spec.relativePath}: expected at least ${spec.minBytes}, got ${fileBytes}`,
      );
    }
    fs.renameSync(tmp, dest);
    doneBytes += contentLength || fileBytes;
  }

  report?.('NSFW model ready', totalBytes, totalBytes);
}
