import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import { modelsDir } from '../paths';
import { createThrottledDownloadProgress } from '../progressReporting';

const HF_BASE = 'https://huggingface.co/fal/AuraFace-v1/resolve/main';

export interface AuraFaceModelSpec {
  filename: string;
  expectedBytes: number;
}

export const AURAFACE_MODELS: AuraFaceModelSpec[] = [
  { filename: 'scrfd_10g_bnkps.onnx', expectedBytes: 16_923_827 },
  { filename: 'glintr100.onnx', expectedBytes: 260_694_151 },
  { filename: 'LICENSE.md', expectedBytes: 0 },
];

export type DownloadProgressCallback = (label: string, done: number, total: number) => void;

export function auraFaceModelsDir(): string {
  const dir = path.join(modelsDir(), 'auraface');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function auraFaceModelPath(filename: string): string {
  return path.join(auraFaceModelsDir(), filename);
}

export function isAuraFaceModelPresent(spec: AuraFaceModelSpec): boolean {
  const filePath = auraFaceModelPath(spec.filename);
  if (!fs.existsSync(filePath)) return false;
  if (spec.expectedBytes === 0) return true;
  const stat = fs.statSync(filePath);
  return stat.size === spec.expectedBytes;
}

export async function downloadAuraFaceModels(onProgress?: DownloadProgressCallback): Promise<void> {
  const report = onProgress ? createThrottledDownloadProgress(onProgress) : undefined;
  const models = AURAFACE_MODELS.filter((m) => m.filename !== 'LICENSE.md' || !isAuraFaceModelPresent(m));
  const required = AURAFACE_MODELS.filter((m) => m.expectedBytes > 0);
  const missing = required.filter((m) => !isAuraFaceModelPresent(m));
  const alsoLicense = !fs.existsSync(auraFaceModelPath('LICENSE.md'));

  if (missing.length === 0 && !alsoLicense) return;

  const toFetch = [...missing];
  if (alsoLicense) toFetch.push({ filename: 'LICENSE.md', expectedBytes: 0 });

  let doneBytes = 0;
  const totalBytes = missing.reduce((s, m) => s + m.expectedBytes, 0) || 1;

  for (const spec of toFetch) {
    const dest = auraFaceModelPath(spec.filename);
    const tmp = `${dest}.part`;
    const url = `${HF_BASE}/${spec.filename}`;

    report?.(`Downloading ${spec.filename}`, doneBytes, totalBytes);

    const response = await fetch(url);
    if (!response.ok || !response.body) {
      throw new Error(`Failed to download ${spec.filename}: HTTP ${response.status}`);
    }

    const contentLength = Number(response.headers.get('content-length') ?? spec.expectedBytes);
    const nodeStream = Readable.fromWeb(response.body as import('stream/web').ReadableStream);
    const chunks: Buffer[] = [];
    let fileBytes = 0;

    for await (const chunk of nodeStream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(buf);
      fileBytes += buf.length;
      if (spec.expectedBytes > 0) {
        report?.(
          `Downloading ${spec.filename}`,
          doneBytes + fileBytes,
          totalBytes,
        );
      }
    }

    fs.writeFileSync(tmp, Buffer.concat(chunks));
    if (spec.expectedBytes > 0 && fileBytes !== spec.expectedBytes) {
      fs.unlinkSync(tmp);
      throw new Error(
        `Download size mismatch for ${spec.filename}: expected ${spec.expectedBytes}, got ${fileBytes}`,
      );
    }
    fs.renameSync(tmp, dest);
    doneBytes += contentLength || fileBytes;
  }

  report?.('Face models ready', totalBytes, totalBytes);
}
