import path from 'path';
import os from 'os';
import { configurePaths } from '../server/core/paths.ts';
import { decodeImageForAnalysis } from '../server/core/ai/imageDecode.ts';
import { detectFaces } from '../server/core/ai/faceAnalysis.ts';
import { classifyScene } from '../server/core/ai/sceneClassification.ts';

configurePaths({ userDataDir: path.join(os.homedir(), 'AppData', 'Roaming', 'media-manager') });

const samples = process.argv.slice(2);
if (samples.length === 0) {
  console.error('Usage: npx tsx scripts/test-analyze-one.mjs <path> [photoId]');
  process.exit(1);
}

const filePath = samples[0];
const photoId = samples[1] ?? 'test-photo';

console.log('Testing', filePath);

try {
  const decoded = await decodeImageForAnalysis(filePath, photoId);
  console.log('decode:', decoded ? `${decoded.width}x${decoded.height}` : 'null');
} catch (e) {
  console.error('decode THREW:', e.message);
}

try {
  const faces = await detectFaces(filePath, photoId);
  console.log('faces:', faces.length);
} catch (e) {
  console.error('detectFaces THREW:', e.message);
}

try {
  const tags = await classifyScene(filePath, photoId, 0.15);
  console.log('tags:', tags.length, tags.slice(0, 3));
} catch (e) {
  console.error('classifyScene THREW:', e.message);
}
