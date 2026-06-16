import { parentPort } from 'worker_threads';
import sharp from 'sharp';

function computeDhashFromBuffer(buf: Buffer): string {
  let bits = 0n;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = buf[row * 9 + col];
      const right = buf[row * 9 + col + 1];
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

async function computeDhash(inputPath: string): Promise<string> {
  const buf = await sharp(inputPath, { sequentialRead: true })
    .grayscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer();
  return computeDhashFromBuffer(buf);
}

parentPort?.on('message', (inputPath: string) => {
  void computeDhash(inputPath)
    .then((dhash) => parentPort?.postMessage({ dhash }))
    .catch((err) => parentPort?.postMessage({ error: String((err as Error)?.message ?? err) }));
});
