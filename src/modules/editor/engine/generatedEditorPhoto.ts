import type { PhotoRecord } from '../../../shared/types';
import { randomId } from '../../../shared/randomId';
import { isBlankEditorPhoto } from './blankDocument';

export const GENERATED_EDITOR_ID_PREFIX = '__editor-generated__';

export function isGeneratedEditorPhoto(photo: Pick<PhotoRecord, 'id'>): boolean {
  return photo.id.startsWith(GENERATED_EDITOR_ID_PREFIX);
}

export function isStandaloneEditorPhoto(photo: Pick<PhotoRecord, 'id'>): boolean {
  return isBlankEditorPhoto(photo) || isGeneratedEditorPhoto(photo);
}

export function createGeneratedEditorPhoto(
  url: string,
  prompt?: string,
  subjectPersonName?: string,
): PhotoRecord {
  const subject = prompt?.trim();
  const name =
    subjectPersonName && subject && !subject.toLowerCase().includes(subjectPersonName.toLowerCase())
      ? `${subjectPersonName} — ${subject}`.slice(0, 80)
      : subject?.slice(0, 80) || subjectPersonName?.slice(0, 80) || 'Generated image';
  return {
    id: `${GENERATED_EDITOR_ID_PREFIX}${randomId()}`,
    path: url,
    locationId: '',
    name,
    ext: '.png',
    kind: 'photo',
    size: 0,
    mtimeMs: Date.now(),
    width: 0,
    height: 0,
  };
}
