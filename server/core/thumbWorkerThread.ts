import { parentPort } from 'worker_threads';
import sharp from 'sharp';
import * as fs from 'fs';

export interface ThumbWorkerJob {
  inputPath: string;
  outPath: string;
  thumbSize: number;
}

parentPort?.on('message', (job: ThumbWorkerJob) => {
  const tmp = `${job.outPath}.tmp-${process.pid}`;
  void sharp(job.inputPath, { failOn: 'truncated', sequentialRead: true })
    .rotate()
    .resize(job.thumbSize, job.thumbSize, { fit: 'cover', position: 'attention' })
    .webp({ quality: 78 })
    .toFile(tmp)
    .then(() => {
      fs.renameSync(tmp, job.outPath);
      parentPort?.postMessage({ ok: true });
    })
    .catch((err) =>
      parentPort?.postMessage({ error: String((err as Error)?.message ?? err) }),
    );
});
