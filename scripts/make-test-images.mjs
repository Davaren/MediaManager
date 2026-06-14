// Generates a small test photo set in ./test-photos, including exact and
// visually similar (resized) duplicates, for manual and automated testing.
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const outDir = path.resolve('test-photos');
fs.mkdirSync(path.join(outDir, 'subfolder'), { recursive: true });

function pattern(width, height, fn) {
  const buf = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fn(x / width, y / height);
      const i = (y * width + x) * 3;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
    }
  }
  return sharp(buf, { raw: { width, height, channels: 3 } });
}

const sunset = (u, v) => [
  Math.round(255 * (1 - v) * 0.9 + 30),
  Math.round(120 * (1 - v) + 40 * u),
  Math.round(80 * v + 60),
];
const checker = (u, v) => {
  const on = (Math.floor(u * 8) + Math.floor(v * 8)) % 2 === 0;
  return on ? [40, 90, 200] : [230, 230, 240];
};
const rings = (u, v) => {
  const d = Math.hypot(u - 0.5, v - 0.5);
  const c = Math.round(128 + 127 * Math.sin(d * 40));
  return [c, 255 - c, 120];
};

await pattern(800, 600, sunset).jpeg({ quality: 92 }).toFile(path.join(outDir, 'sunset.jpg'));
fs.copyFileSync(path.join(outDir, 'sunset.jpg'), path.join(outDir, 'subfolder', 'sunset (copy).jpg'));
await pattern(800, 600, sunset)
  .resize(400, 300)
  .jpeg({ quality: 70 })
  .toFile(path.join(outDir, 'sunset-small.jpg'));

await pattern(640, 480, checker).png().toFile(path.join(outDir, 'checker.png'));
await pattern(640, 480, rings).webp().toFile(path.join(outDir, 'rings.webp'));

console.log('Created test images in', outDir);
for (const f of fs.readdirSync(outDir, { recursive: true })) console.log(' -', f);
