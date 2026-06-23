import {
  EDIT_REFERENCE_SLOTS,
  IP_ADAPTER_REFERENCE_SLOTS,
  MAX_SELECTED_REFERENCE_PHOTOS,
  MAX_SELECTED_REFERENCE_PHOTOS_NO_AVATAR,
  MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR,
  maxSelectedReferencePhotos,
  tooManySelectedReply,
} from '../../../src/shared/generationReference';

export {
  MAX_SELECTED_REFERENCE_PHOTOS,
  MAX_SELECTED_REFERENCE_PHOTOS_NO_AVATAR,
  MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR,
  EDIT_REFERENCE_SLOTS,
  IP_ADAPTER_REFERENCE_SLOTS,
  maxSelectedReferencePhotos,
  tooManySelectedReply,
};

export interface GenerationReferenceLayout {
  /** Edit / Qwen image1–image3 — full-frame base64 JPEG. */
  editImages: (string | undefined)[];
  /** IP-Adapter slots 1–4 — portrait crop base64 JPEG. */
  ipAdapterImages: (string | undefined)[];
  referencePhotoIds?: string[];
  personId?: string;
  personName?: string;
  /** Person avatar crop was sent as a generation reference. */
  usesPersonAvatar?: boolean;
}

export type LayoutGenerationReferencesInput = {
  /** Portrait crop for IP slot 1 and edit full-frame when 0 photos. */
  avatarPortraitBase64?: string;
  /** Full-frame avatar for edit slot 1 when 0 photos selected. */
  avatarFullFrameBase64?: string;
  /** Ordered photo ids (0–7). */
  photoIds: string[];
  /** Full-frame base64 per photo id (same order as photoIds). */
  photoFullFrameBase64: (string | undefined)[];
  /** Portrait crop base64 per photo id (same order as photoIds). */
  photoPortraitBase64: (string | undefined)[];
  personId?: string;
  personName?: string;
  /** When true, avatar always occupies IP slot 1 when available; photos use IP slots 2–4. */
  personInScope: boolean;
};

function fillEditSlots(
  editImages: (string | undefined)[],
  photoFullFrameBase64: (string | undefined)[],
  photoCount: number,
): void {
  const editCount = Math.min(photoCount, EDIT_REFERENCE_SLOTS);
  for (let i = 0; i < editCount; i++) {
    editImages[i] = photoFullFrameBase64[i];
  }
}

function fillIpPortraitSlots(
  ipAdapterImages: (string | undefined)[],
  photoPortraitBase64: (string | undefined)[],
  photoFullFrameBase64: (string | undefined)[],
  photoCount: number,
  startIndex: number,
  ipStartSlot: number,
): void {
  const ipPhotoSlots = IP_ADAPTER_REFERENCE_SLOTS - ipStartSlot;
  const available = Math.min(photoCount - startIndex, ipPhotoSlots);
  for (let i = 0; i < available; i++) {
    const photoIndex = startIndex + i;
    ipAdapterImages[ipStartSlot + i] =
      photoPortraitBase64[photoIndex] ?? photoFullFrameBase64[photoIndex];
  }
}

export function layoutGenerationReferences(
  input: LayoutGenerationReferencesInput,
): GenerationReferenceLayout {
  const editImages: (string | undefined)[] = [undefined, undefined, undefined];
  const ipAdapterImages: (string | undefined)[] = [undefined, undefined, undefined, undefined];

  const photoCount = input.photoIds.length;
  const hasAvatarPortrait = Boolean(input.avatarPortraitBase64);
  const hasAvatarFullFrame = Boolean(input.avatarFullFrameBase64);

  if (photoCount === 0) {
    if (hasAvatarFullFrame) editImages[0] = input.avatarFullFrameBase64;
    if (hasAvatarPortrait) ipAdapterImages[0] = input.avatarPortraitBase64;
  } else if (input.personInScope && hasAvatarPortrait) {
    fillEditSlots(editImages, input.photoFullFrameBase64, photoCount);
    ipAdapterImages[0] = input.avatarPortraitBase64;
    const ipPhotoStartIndex =
      photoCount > EDIT_REFERENCE_SLOTS ? EDIT_REFERENCE_SLOTS : 0;
    fillIpPortraitSlots(
      ipAdapterImages,
      input.photoPortraitBase64,
      input.photoFullFrameBase64,
      photoCount,
      ipPhotoStartIndex,
      1,
    );
  } else if (input.personInScope) {
    fillEditSlots(editImages, input.photoFullFrameBase64, photoCount);
    const ipPhotoStartIndex =
      photoCount > EDIT_REFERENCE_SLOTS ? EDIT_REFERENCE_SLOTS : 0;
    fillIpPortraitSlots(
      ipAdapterImages,
      input.photoPortraitBase64,
      input.photoFullFrameBase64,
      photoCount,
      ipPhotoStartIndex,
      0,
    );
  } else {
    fillEditSlots(editImages, input.photoFullFrameBase64, photoCount);
    fillIpPortraitSlots(
      ipAdapterImages,
      input.photoPortraitBase64,
      input.photoFullFrameBase64,
      photoCount,
      EDIT_REFERENCE_SLOTS,
      0,
    );
  }

  const usesPersonAvatar =
    photoCount === 0
      ? hasAvatarPortrait || hasAvatarFullFrame
      : Boolean(input.personInScope && hasAvatarPortrait);

  return {
    editImages,
    ipAdapterImages,
    referencePhotoIds: photoCount > 0 ? [...input.photoIds] : undefined,
    personId: input.personId,
    personName: input.personName,
    usesPersonAvatar: usesPersonAvatar || undefined,
  };
}

export function countDefinedSlots(slots: (string | undefined)[]): number {
  return slots.filter((s) => Boolean(s?.length)).length;
}

export function hasMultiReferenceLayout(layout: GenerationReferenceLayout): boolean {
  const editCount = countDefinedSlots(layout.editImages);
  const ipCount = countDefinedSlots(layout.ipAdapterImages);
  return editCount > 1 || ipCount > 0 || (editCount === 1 && ipCount === 1);
}
