import * as path from 'path';
import { parseExif } from '../exifrRead';
import { readLivePhotoSignals } from '../livePhotoMetadata';

const filePath = process.argv[2] ?? 'D:/Pictures/2026-06-21/118.HEIC';

async function main(): Promise<void> {
  console.log('file', filePath);
  console.log('signals', await readLivePhotoSignals(filePath, 'photo', '.heic'));

  const variants: Array<Record<string, unknown>> = [
    { xmp: true, mergeOutput: true, translateKeys: false, translateValues: false },
    { xmp: true, makerNote: true, mergeOutput: true, translateKeys: false, translateValues: false },
    { tiff: true, xmp: true, makerNote: true, mergeOutput: true, translateKeys: false, translateValues: false },
    { tiff: true, xmp: true, mergeOutput: true },
    { iptc: true, xmp: true, mergeOutput: true, translateKeys: false, translateValues: false },
  ];

  for (let i = 0; i < variants.length; i++) {
    try {
      const data = (await parseExif(filePath, variants[i])) as Record<string, unknown> | undefined;
      const keys = data ? Object.keys(data).filter((k) => /content|identifier|apple|maker|17/i.test(k)) : [];
      console.log(`variant ${i}`, keys);
      if (data?.ContentIdentifier) console.log('  ContentIdentifier', data.ContentIdentifier);
      if (data?.contentIdentifier) console.log('  contentIdentifier', data.contentIdentifier);
      const maker = data?.makerNote as Record<string, unknown> | undefined;
      if (maker) {
        const mk = Object.keys(maker).filter((k) => /content|identifier|17/i.test(k));
        console.log('  maker keys', mk, maker.ContentIdentifier, maker[17]);
      }
      const apple = data?.Apple as Record<string, unknown> | undefined;
      if (apple?.ContentIdentifier) console.log('  Apple.ContentIdentifier', apple.ContentIdentifier);
    } catch (err) {
      console.log(`variant ${i} error`, err);
    }
  }
}

void main();
