// Smoke test for the organize engine in a sandbox folder.
// Run after make-test-images.mjs, plus:
//   npx esbuild electron/organizer.ts --bundle --platform=node --external:electron --external:sharp --external:ffmpeg-static --format=cjs --outfile=dist-electron/organizer.test.cjs
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { planOrganize, applyOrganize } = require('../dist-electron/organizer.test.cjs');

// Sandbox: copy test-photos, add a name collision (second sunset.jpg).
const src = path.resolve('test-photos');
const root = path.resolve('test-organize-sandbox');
fs.rmSync(root, { recursive: true, force: true });
fs.cpSync(src, root, { recursive: true });
fs.mkdirSync(path.join(root, 'other'), { recursive: true });
fs.copyFileSync(path.join(root, 'checker.png'), path.join(root, 'other', 'sunset.jpg'));

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.3gp']);
const location = { id: 'loc1', path: root, addedAt: Date.now() };

function buildPhotos() {
  const photos = [];
  for (const f of fs.readdirSync(root, { recursive: true })) {
    const full = path.join(root, String(f));
    if (!fs.statSync(full).isFile()) continue;
    const stat = fs.statSync(full);
    const ext = path.extname(full).toLowerCase();
    photos.push({
      id: crypto.createHash('sha1').update(full.toLowerCase()).digest('hex'),
      path: full,
      locationId: 'loc1',
      name: path.basename(full),
      ext,
      kind: VIDEO_EXTS.has(ext) ? 'video' : 'photo',
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    });
  }
  return photos;
}

function makeIndex(photos) {
  return {
    records: new Map(photos.map((p) => [p.id, p])),
    get(id) {
      return this.records.get(id);
    },
    upsert(r) {
      this.records.set(r.id, r);
    },
    remove(id) {
      this.records.delete(id);
    },
    flush() {},
  };
}

let failed = false;
function check(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    failed = true;
  } else {
    console.log('ok:', msg);
  }
}

// --- Pattern: type (exercises the collision rename) ---
let photos = buildPhotos();
let index = makeIndex(photos);
const fileCountBefore = photos.length;
const options = { locationIds: ['loc1'], pattern: 'type', cleanupEmptyDirs: true };
const plan = planOrganize(photos, [location], options);

check(plan.moves.length > 0, `plan has moves (${plan.moves.length})`);
check(
  plan.moves.some((m) => m.renamed && /sunset \(2\)\.jpg$/i.test(m.to)),
  'name collision gets a " (2)" suffix',
);

const result = await applyOrganize(plan, index, [location], () => {});
check(result.failed.length === 0, `no failures (${result.failed.length})`);
check(result.moved === plan.moves.length, `all planned moves applied (${result.moved})`);

const after = buildPhotos();
check(after.length === fileCountBefore, `no files lost (${after.length}/${fileCountBefore})`);
check(
  after.every((p) => {
    const rel = path.relative(root, p.path);
    const top = rel.split(path.sep)[0];
    return top === p.ext.replace('.', '').toUpperCase();
  }),
  'every file sits under its type folder',
);
check(!fs.existsSync(path.join(root, 'subfolder')), 'emptied subfolder was cleaned up');

// Index re-key: every file on disk has a matching index record with correct path.
check(
  after.every((p) => index.get(p.id)?.path === p.path),
  'index re-keyed to new paths',
);

// --- Idempotence: planning again finds nothing to move ---
const plan2 = planOrganize(after, [location], options);
check(plan2.moves.length === 0, 'second plan is a no-op');
check(plan2.alreadyOrganized === after.length, 'all files counted as already organized');

// --- Pattern: year-month on the organized tree ---
const plan3 = planOrganize(after, [location], { ...options, pattern: 'year-month' });
const year = new Date().getFullYear();
check(
  plan3.moves.every((m) => path.relative(root, m.to).startsWith(String(year))),
  'year-month pattern targets year folders',
);

fs.rmSync(root, { recursive: true, force: true });
console.log(failed ? 'RESULT: FAIL' : 'RESULT: PASS');
process.exit(failed ? 1 : 0);
