/** Edit / Qwen image1–image3 — full-frame slots. */
export const EDIT_REFERENCE_SLOTS = 3;

/** IP-Adapter portrait slots (ip1 may be avatar when person in scope). */
export const IP_ADAPTER_REFERENCE_SLOTS = 4;

/** Total reference positions across edit + IP paths. */
export const MAX_REFERENCE_SLOTS_TOTAL = EDIT_REFERENCE_SLOTS + IP_ADAPTER_REFERENCE_SLOTS;

/** Max library photos when a person avatar occupies an IP slot. */
export const MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR = 6;

/** Max library photos when no person context or no avatar is available. */
export const MAX_SELECTED_REFERENCE_PHOTOS_NO_AVATAR = 7;

/** Absolute max for schema validation and grid slice caps. */
export const MAX_SELECTED_REFERENCE_PHOTOS = MAX_SELECTED_REFERENCE_PHOTOS_NO_AVATAR;

export function maxSelectedReferencePhotos(input: {
  personInScope: boolean;
  avatarAvailable: boolean;
}): number {
  return input.personInScope && input.avatarAvailable
    ? MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR
    : MAX_SELECTED_REFERENCE_PHOTOS_NO_AVATAR;
}

export function tooManySelectedReply(count: number, max = MAX_SELECTED_REFERENCE_PHOTOS_NO_AVATAR): string {
  return `Please select at most ${max} photos for generation (you have ${count} selected).`;
}
