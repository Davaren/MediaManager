import fs from 'fs';
import path from 'path';

const root = path.resolve(import.meta.dirname, '..');
const src = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
const lines = src.split('\n');

let i = 0;
while (i < lines.length && !lines[i].startsWith('* {')) i++;
const tokens = lines.slice(0, i).join('\n');
const restStart = i;

const sections = [];
let current = { name: 'base', lines: [] };
for (let j = restStart; j < lines.length; j++) {
  const line = lines[j];
  const m = line.match(/^\/\* -+ (.+?) -+ \*\//);
  if (m) {
    if (current.lines.length) sections.push(current);
    current = { name: m[1], lines: [line] };
  } else {
    current.lines.push(line);
  }
}
if (current.lines.length) sections.push(current);

function mapSection(name) {
  const n = name.toLowerCase();
  if (
    n.includes('view loading') ||
    n.includes('app layout') ||
    n.includes('theme toggle') ||
    n.includes('main content') ||
    n.includes('library layout')
  ) {
    return 'layout';
  }
  if (
    n.includes('photo grid') ||
    n.includes('tile') ||
    n.includes('list view') ||
    n.includes('details view')
  ) {
    return 'grid';
  }
  if (n.includes('menu') || n.includes('view mode')) return 'menus';
  if (n.includes('button')) return 'buttons';
  if (n.includes('preview') || n.includes('lightbox')) return 'preview-lightbox';
  if (n.includes('wizard') || n.includes('review step')) return 'wizards';
  if (n.includes('editor')) return 'editor';
  if (n.includes('background') || n.includes('resize') || n.includes('scrollbar')) {
    return 'shell';
  }
  if (n.includes('ai') || n.includes('face') || n.includes('phone')) return 'ai-faces';
  if (n.includes('mobile')) return 'mobile';
  return 'misc';
}

const buckets = {};
for (const s of sections) {
  const file = mapSection(s.name);
  if (!buckets[file]) buckets[file] = [];
  buckets[file].push(...s.lines, '');
}

const dir = path.join(root, 'src/styles');
fs.mkdirSync(path.join(dir, 'components'), { recursive: true });
fs.writeFileSync(path.join(dir, 'tokens.css'), `${tokens.trim()}\n`);

const baseContent = (buckets.base ?? []).join('\n');
fs.writeFileSync(path.join(dir, 'base.css'), `${baseContent.trim()}\n`);

for (const [file, content] of Object.entries(buckets)) {
  if (file === 'base') continue;
  const target =
    file === 'misc'
      ? path.join(dir, 'misc.css')
      : path.join(dir, 'components', `${file}.css`);
  fs.writeFileSync(target, `${content.join('\n').trim()}\n`);
}

const imports = [
  './tokens.css',
  './base.css',
  './components/layout.css',
  './components/grid.css',
  './components/menus.css',
  './components/buttons.css',
  './components/preview-lightbox.css',
  './components/wizards.css',
  './components/editor.css',
  './components/shell.css',
  './components/ai-faces.css',
  './components/mobile.css',
  './utilities.css',
];
if (buckets.misc) imports.splice(imports.length - 1, 0, './misc.css');

fs.writeFileSync(
  path.join(dir, 'index.css'),
  `${imports.map((i) => `@import '${i}';`).join('\n')}\n`,
);

console.log('Split complete:', Object.keys(buckets));
