// Generates small test videos in ./test-photos using the bundled ffmpeg:
// a 3s MP4, an exact copy of it, and a distinct WebM.
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const ffmpeg = require('ffmpeg-static');

const outDir = path.resolve('test-photos');
fs.mkdirSync(outDir, { recursive: true });

function run(args) {
  const res = spawnSync(ffmpeg, args, { stdio: 'inherit' });
  if (res.status !== 0) throw new Error(`ffmpeg failed: ${args.join(' ')}`);
}

const mp4 = path.join(outDir, 'clip.mp4');
run(['-f', 'lavfi', '-i', 'testsrc=duration=3:size=320x240:rate=10', '-pix_fmt', 'yuv420p', '-y', mp4]);
fs.copyFileSync(mp4, path.join(outDir, 'clip-copy.mp4'));
run([
  '-f', 'lavfi', '-i', 'smptebars=duration=2:size=320x240:rate=10',
  '-c:v', 'libvpx-vp9', '-y', path.join(outDir, 'bars.webm'),
]);

console.log('Created test videos: clip.mp4, clip-copy.mp4, bars.webm');
