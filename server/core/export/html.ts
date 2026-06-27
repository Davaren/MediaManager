import * as path from 'path';
import type {
  FaceBox,
  FaceRecord,
  Person,
  PersonWithStats,
  PhotoAnalysis,
  PhotoMetadata,
  PhotoRecord,
} from '../../../src/shared/types';
import { recordSortDateMs } from '../../../src/shared/recordSortDate';
import { sanitizePathSegment } from '../backups/export/sanitize';

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function stars(rating: number | undefined): string {
  if (!rating || rating < 1) return '';
  return '★'.repeat(Math.min(5, Math.round(rating))) + '☆'.repeat(Math.max(0, 5 - Math.round(rating)));
}

export function makePhotoSlug(index: number, total: number, fileName: string): string {
  const pad = String(total).length;
  const num = String(index + 1).padStart(Math.max(pad, 4), '0');
  const base = path.basename(fileName, path.extname(fileName));
  return `${num}-${sanitizePathSegment(base)}`;
}

export interface FaceExportInfo {
  faceId: string;
  box: FaceBox;
  personName: string;
  highlighted: boolean;
}

export interface PhotoExportEntry {
  slug: string;
  photo: PhotoRecord;
  metadata: PhotoMetadata | null;
  analysis: PhotoAnalysis | null;
  faces: FaceExportInfo[];
  displayRelPath: string;
  thumbRelPath: string;
  videoRelPath?: string;
  detailFileName: string;
  dateTakenMs: number;
}

function faceBoxStyle(box: FaceBox): string {
  return `left:${box.x * 100}%;top:${box.y * 100}%;width:${box.w * 100}%;height:${box.h * 100}%`;
}

function buildSearchText(entry: PhotoExportEntry): string {
  const parts: string[] = [entry.photo.name];
  if (entry.metadata?.caption) parts.push(entry.metadata.caption);
  if (entry.metadata?.notes) parts.push(entry.metadata.notes);
  if (entry.metadata?.tags?.length) parts.push(...entry.metadata.tags);
  for (const face of entry.faces) {
    if (face.personName) parts.push(face.personName);
  }
  if (entry.analysis?.suggestedTags?.length) parts.push(...entry.analysis.suggestedTags);
  if (entry.analysis?.sceneTags?.length) {
    parts.push(...entry.analysis.sceneTags.map((t) => t.tag));
  }
  if (entry.analysis?.ollamaCaption) parts.push(entry.analysis.ollamaCaption);
  return parts.join(' ').toLowerCase();
}

function metadataSection(title: string, body: string): string {
  if (!body.trim()) return '';
  return `<section class="meta-section"><h3>${escapeHtml(title)}</h3>${body}</section>`;
}

function tagList(tags: string[]): string {
  if (tags.length === 0) return '';
  return `<ul class="tag-list">${tags.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`;
}

function renderFaceBoxes(faces: FaceExportInfo[]): string {
  return faces
    .map(
      (f) =>
        `<div class="face-box${f.highlighted ? ' highlighted' : ''}" style="${faceBoxStyle(f.box)}">` +
        `<span class="face-label">${escapeHtml(f.personName)}</span></div>`,
    )
    .join('\n');
}

export function buildFaceExportInfo(
  faces: FaceRecord[],
  people: Person[],
  exportedPersonId: string,
): FaceExportInfo[] {
  const peopleById = new Map(people.map((p) => [p.id, p.name]));
  return faces.map((face) => ({
    faceId: face.id,
    box: face.box,
    personName: face.personId ? (peopleById.get(face.personId) ?? 'Unknown') : 'Unknown',
    highlighted: face.personId === exportedPersonId,
  }));
}

export function buildPhotoExportEntry(
  index: number,
  total: number,
  photo: PhotoRecord,
  metadata: PhotoMetadata | null,
  analysis: PhotoAnalysis | null,
  faces: FaceRecord[],
  people: Person[],
  exportedPersonId: string,
  opts: { hasVideo: boolean },
): PhotoExportEntry {
  const slug = makePhotoSlug(index, total, photo.name);
  const ext = opts.hasVideo ? path.extname(photo.name).toLowerCase() : '.jpg';
  return {
    slug,
    photo,
    metadata,
    analysis,
    faces: buildFaceExportInfo(faces, people, exportedPersonId),
    displayRelPath: `media/${slug}.jpg`,
    thumbRelPath: `thumbs/${slug}.webp`,
    videoRelPath: opts.hasVideo ? `media/${slug}${ext}` : undefined,
    detailFileName: `${slug}.html`,
    dateTakenMs: recordSortDateMs({ ...photo, metadata }) ?? undefined,
  };
}

export function formatExportCss(): string {
  return `/* Media Manager person export */
:root {
  color-scheme: light dark;
  --bg: #f4f4f6;
  --card: #fff;
  --text: #1a1a22;
  --muted: #5c5c6e;
  --border: #d8d8e0;
  --accent: #2563eb;
  --face: rgba(255, 180, 0, 0.85);
  --face-hi: rgba(37, 99, 235, 0.9);
  --face-bg: rgba(0, 0, 0, 0.65);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #12121a;
    --card: #1e1e2a;
    --text: #ececf2;
    --muted: #9a9ab0;
    --border: #333348;
    --accent: #60a5fa;
    --face-bg: rgba(0, 0, 0, 0.8);
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.5;
}
a { color: var(--accent); }
header {
  padding: 1.25rem 1.5rem;
  background: var(--card);
  border-bottom: 1px solid var(--border);
}
header h1 { margin: 0 0 0.25rem; font-size: 1.5rem; }
header p { margin: 0; color: var(--muted); font-size: 0.95rem; }
main { padding: 1.25rem 1.5rem 2rem; max-width: 1200px; margin: 0 auto; }
.search-bar { margin-bottom: 1.25rem; }
.search-bar input {
  width: 100%;
  max-width: 480px;
  padding: 0.6rem 0.85rem;
  font-size: 1rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--card);
  color: var(--text);
}
.search-status { margin: 0.4rem 0 0; font-size: 0.9rem; color: var(--muted); min-height: 1.25rem; }
.photo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 1rem;
}
.photo-card {
  display: block;
  text-decoration: none;
  color: inherit;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 10px;
  overflow: hidden;
  transition: box-shadow 0.15s;
}
.photo-card:hover { box-shadow: 0 4px 16px rgba(0,0,0,0.12); }
.photo-card img {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  background: var(--bg);
}
.photo-card-body { padding: 0.6rem 0.75rem 0.75rem; }
.photo-card-date { font-size: 0.8rem; color: var(--muted); }
.photo-card-caption {
  font-size: 0.9rem;
  margin-top: 0.2rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.detail-nav {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
  font-size: 0.95rem;
}
.detail-layout {
  display: grid;
  grid-template-columns: 1fr;
  gap: 1.5rem;
}
@media (min-width: 800px) {
  .detail-layout { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); }
}
.photo-stage {
  position: relative;
  display: inline-block;
  max-width: 100%;
  background: #000;
  border-radius: 8px;
  overflow: hidden;
}
.photo-stage img, .photo-stage video {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
}
.face-box {
  position: absolute;
  border: 2px solid var(--face);
  box-sizing: border-box;
  pointer-events: none;
}
.face-box.highlighted { border-color: var(--face-hi); border-width: 3px; }
.face-label {
  position: absolute;
  bottom: 100%;
  left: 0;
  margin-bottom: 2px;
  padding: 2px 6px;
  font-size: 0.75rem;
  white-space: nowrap;
  background: var(--face-bg);
  color: #fff;
  border-radius: 4px;
}
.meta-panel {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 1rem 1.25rem;
}
.meta-section { margin-bottom: 1.25rem; }
.meta-section:last-child { margin-bottom: 0; }
.meta-section h3 {
  margin: 0 0 0.5rem;
  font-size: 0.85rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
}
.meta-section p { margin: 0.25rem 0; }
.meta-dl { margin: 0; }
.meta-dl dt { font-weight: 600; font-size: 0.85rem; color: var(--muted); margin-top: 0.5rem; }
.meta-dl dt:first-child { margin-top: 0; }
.meta-dl dd { margin: 0.15rem 0 0; }
.tag-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
}
.tag-list li {
  padding: 0.2rem 0.55rem;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 999px;
  font-size: 0.85rem;
}
.rating { color: #eab308; letter-spacing: 0.05em; }
.video-note { font-size: 0.9rem; color: var(--muted); margin-top: 0.5rem; }
`;
}

export function formatIndexSearchScript(): string {
  return `(function(){
  var input=document.getElementById('photo-search');
  var grid=document.getElementById('photo-grid');
  var status=document.getElementById('search-status');
  if(!input||!grid||!status)return;
  var cards=Array.prototype.slice.call(grid.querySelectorAll('.photo-card'));
  var total=cards.length;
  function filter(){
    var q=input.value.trim().toLowerCase();
    var terms=q?q.split(/\\s+/).filter(Boolean):[];
    var visible=0;
    for(var i=0;i<cards.length;i++){
      var card=cards[i];
      var hay=card.getAttribute('data-search')||'';
      var match=!terms.length||terms.every(function(t){return hay.indexOf(t)!==-1;});
      card.style.display=match?'':'none';
      if(match)visible++;
    }
    status.textContent=terms.length?visible+' of '+total+' photos':'';
  }
  input.addEventListener('input',filter);
})();`;
}

export function formatCollectionIndex(
  title: string,
  entries: PhotoExportEntry[],
  exportedAt: Date,
  subtitle?: string,
): string {
  const cards = entries
    .map((entry) => {
      const caption = entry.metadata?.caption?.trim();
      const snippet = caption || entry.photo.name;
      const search = escapeHtml(buildSearchText(entry));
      return (
        `<a class="photo-card" href="photos/${escapeHtml(entry.detailFileName)}" data-search="${search}">` +
        `<img src="${escapeHtml(entry.thumbRelPath)}" alt="${escapeHtml(entry.photo.name)}" loading="lazy">` +
        `<div class="photo-card-body">` +
        `<div class="photo-card-date">${escapeHtml(formatDate(entry.dateTakenMs))}</div>` +
        `<div class="photo-card-caption">${escapeHtml(snippet)}</div>` +
        `</div></a>`
      );
    })
    .join('\n');

  const sub = subtitle ?? `${entries.length} photo${entries.length === 1 ? '' : 's'} · Exported ${escapeHtml(formatDate(exportedAt.getTime()))}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} – Media Manager Export</title>
  <link rel="stylesheet" href="assets/style.css">
</head>
<body>
  <header>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(sub)}</p>
  </header>
  <main>
    <div class="search-bar">
      <input type="search" id="photo-search" placeholder="Search captions, tags, people…" autocomplete="off" aria-label="Search photos">
      <p class="search-status" id="search-status" aria-live="polite"></p>
    </div>
    <div class="photo-grid" id="photo-grid">
${cards}
    </div>
  </main>
  <script>${formatIndexSearchScript()}</script>
</body>
</html>
`;
}

export function formatPersonIndex(
  person: PersonWithStats,
  entries: PhotoExportEntry[],
  exportedAt: Date,
): string {
  return formatCollectionIndex(person.name, entries, exportedAt);
}

function renderPhotoMedia(entry: PhotoExportEntry): string {
  if (entry.videoRelPath) {
    return (
      `<video controls poster="../${escapeHtml(entry.displayRelPath)}" src="../${escapeHtml(entry.videoRelPath)}">` +
      `Your browser does not support video playback.</video>`
    );
  }
  return `<img src="../${escapeHtml(entry.displayRelPath)}" alt="${escapeHtml(entry.photo.name)}">`;
}

export function formatPhotoDetail(
  collectionTitle: string,
  entry: PhotoExportEntry,
  entries: PhotoExportEntry[],
  index: number,
): string {
  const prev = index > 0 ? entries[index - 1] : null;
  const next = index < entries.length - 1 ? entries[index + 1] : null;

  const details = [
    `<dt>Filename</dt><dd>${escapeHtml(entry.photo.name)}</dd>`,
    `<dt>Date</dt><dd>${escapeHtml(formatDate(entry.dateTakenMs))}</dd>`,
    `<dt>Size</dt><dd>${escapeHtml(formatFileSize(entry.photo.size))}</dd>`,
  ];
  if (entry.photo.width && entry.photo.height) {
    details.push(
      `<dt>Dimensions</dt><dd>${entry.photo.width} × ${entry.photo.height}</dd>`,
    );
  }
  if (entry.photo.kind === 'video') {
    details.push(`<dt>Type</dt><dd>Video</dd>`);
  }

  const captionBlock = entry.metadata?.caption
    ? `<p>${escapeHtml(entry.metadata.caption)}</p>`
    : '<p class="muted">No caption</p>';
  const notesBlock = entry.metadata?.notes
    ? `<p><strong>Notes:</strong> ${escapeHtml(entry.metadata.notes)}</p>`
    : '';

  const userTags = entry.metadata?.tags ?? [];
  const rating = entry.metadata?.rating;
  const tagsBlock =
    (userTags.length > 0 ? tagList(userTags) : '<p class="muted">No tags</p>') +
    (rating ? `<p class="rating">${stars(rating)}</p>` : '');

  const peopleNames = [...new Set(entry.faces.map((f) => f.personName))];
  const peopleBlock =
    peopleNames.length > 0
      ? tagList(peopleNames)
      : '<p class="muted">No people tagged</p>';

  const sceneTags = entry.analysis?.sceneTags?.map((t) => t.tag) ?? [];
  const suggestedTags = entry.analysis?.suggestedTags ?? [];
  const aiTags = [...new Set([...sceneTags, ...suggestedTags])];
  const aiBlock = [
    entry.analysis?.ollamaCaption
      ? `<p>${escapeHtml(entry.analysis.ollamaCaption)}</p>`
      : '',
    aiTags.length > 0 ? tagList(aiTags) : '',
  ]
    .filter(Boolean)
    .join('') || '<p class="muted">No AI analysis</p>';

  const nav = [
    '<div class="detail-nav">',
    '<a href="../index.html">← All photos</a>',
    prev ? `<a href="${escapeHtml(prev.detailFileName)}">← Previous</a>` : '',
    next ? `<a href="${escapeHtml(next.detailFileName)}">Next →</a>` : '',
    `<span>${index + 1} / ${entries.length}</span>`,
    '</div>',
  ].join('\n');

  const videoNote =
    entry.photo.kind === 'video' && !entry.videoRelPath
      ? '<p class="video-note">Video format may not play in all browsers. Use the original file if needed.</p>'
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(entry.photo.name)} – ${escapeHtml(collectionTitle)}</title>
  <link rel="stylesheet" href="../assets/style.css">
</head>
<body>
  <header>
    <h1>${escapeHtml(collectionTitle)}</h1>
    <p>${escapeHtml(entry.photo.name)}</p>
  </header>
  <main>
    ${nav}
    <div class="detail-layout">
      <div>
        <div class="photo-stage">
          ${renderPhotoMedia(entry)}
          ${renderFaceBoxes(entry.faces)}
        </div>
        ${videoNote}
      </div>
      <div class="meta-panel">
        ${metadataSection('Details', `<dl class="meta-dl">${details.join('')}</dl>`)}
        ${metadataSection('Caption &amp; notes', captionBlock + notesBlock)}
        ${metadataSection('Tags &amp; rating', tagsBlock)}
        ${metadataSection('People', peopleBlock)}
        ${metadataSection('AI', aiBlock)}
      </div>
    </div>
  </main>
</body>
</html>
`;
}

export function formatCollectionReadme(
  title: string,
  entries: PhotoExportEntry[],
  exportedAt: Date,
  failed: number,
): string {
  const lines = [
    'Media Manager – Photo Export',
    '================================',
    '',
    `Collection: ${title}`,
    `Exported: ${exportedAt.toISOString()}`,
    `Photos: ${entries.length}`,
  ];
  if (failed > 0) lines.push(`Failed: ${failed}`);
  lines.push(
    '',
    'Open index.html in a web browser to browse photos offline.',
    'Search on the index page filters by captions, tags, people, and AI metadata.',
    '',
  );
  return lines.join('\n');
}

export function formatExportReadme(
  person: PersonWithStats,
  entries: PhotoExportEntry[],
  exportedAt: Date,
  failed: number,
): string {
  return formatCollectionReadme(person.name, entries, exportedAt, failed);
}
