import type { PhotoRecord } from '../../../shared/types';
import { randomId } from '../../../shared/randomId';
import { EditorDocument } from './document';

export const BLANK_EDITOR_ID_PREFIX = '__editor-blank__';
export const DEFAULT_BLANK_WIDTH = 1920;
export const DEFAULT_BLANK_HEIGHT = 1080;

export function isBlankEditorPhoto(photo: Pick<PhotoRecord, 'id'>): boolean {
  return photo.id.startsWith(BLANK_EDITOR_ID_PREFIX);
}

export function createBlankEditorPhoto(name = 'Untitled'): PhotoRecord {
  return {
    id: `${BLANK_EDITOR_ID_PREFIX}${randomId()}`,
    path: '',
    locationId: '',
    name,
    ext: '.png',
    kind: 'photo',
    size: 0,
    mtimeMs: Date.now(),
    width: DEFAULT_BLANK_WIDTH,
    height: DEFAULT_BLANK_HEIGHT,
  };
}

export function createBlankDocument(
  width = DEFAULT_BLANK_WIDTH,
  height = DEFAULT_BLANK_HEIGHT,
): EditorDocument {
  const doc = new EditorDocument(width, height);
  doc.addLayer('Background');
  const layer = doc.activeLayer!;
  layer.ctx.fillStyle = '#ffffff';
  layer.ctx.fillRect(0, 0, doc.width, doc.height);
  return doc;
}

export function createDocumentFromImage(img: HTMLImageElement): EditorDocument {
  const doc = new EditorDocument(img.naturalWidth, img.naturalHeight);
  doc.addLayer('Background', img);
  return doc;
}
