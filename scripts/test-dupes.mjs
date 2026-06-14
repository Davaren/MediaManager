// Smoke test for the duplicate engine against ./test-photos.
// Run scripts/make-test-images.mjs first, then:
//   npx esbuild electron/duplicates.ts --bundle --platform=node --external:sharp --format=cjs --outfile=dist-electron/duplicates.test.cjs
//   node scripts/test-dupes.mjs
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { findDuplicates } = require('../dist-electron/duplicates.test.cjs');

const dir = path.resolve('test-photos');
const photos = [];
for (const f of fs.readdirSync(dir, { recursive: true })) {
  const full = path.join(dir, String(f));
  if (!fs.statSync(full).isFile()) continue;
  const stat = fs.statSync(full);
  photos.push({
    id: crypto.createHash('sha1').update(full.toLowerCase()).digest('hex'),
    path: full,
    locationId: 'test',
    name: path.basename(full),
    ext: path.extname(full).toLowerCase(),
    size: stat.size,
    mtimeMs: stat.mtimeMs,
  });
}

const fakeIndex = {
  records: new Map(photos.map((p) => [p.id, p])),
  get(id) {
    return this.records.get(id);
  },
  upsert(r) {
    this.records.set(r.id, r);
  },
  flush() {},
};

const groups = await findDuplicates(
  photos,
  fakeIndex,
  true,
  8,
  () => {},
  () => false,
);

console.log(`Found ${groups.length} group(s):`);
for (const g of groups) {
  console.log(`  [${g.type}] ${g.photos.map((p) => p.name).join(', ')}`);
}

const exact = groups.filter((g) => g.type === 'exact');
const similar = groups.filter((g) => g.type === 'similar');
let failed = false;
if (!exact.some((g) => g.photos.every((p) => p.name.startsWith('sunset')) && g.photos.length === 2)) {
  console.error('FAIL: expected an exact group with the two identical sunset files');
  failed = true;
}
if (!similar.some((g) => g.photos.some((p) => p.name === 'sunset-small.jpg'))) {
  console.error('FAIL: expected a similar group containing sunset-small.jpg');
  failed = true;
}
if (groups.some((g) => g.photos.some((p) => p.name === 'checker.png' || p.name === 'rings.webp'))) {
  console.error('FAIL: unique images were grouped as duplicates');
  failed = true;
}
console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exit(failed ? 1 : 0);
