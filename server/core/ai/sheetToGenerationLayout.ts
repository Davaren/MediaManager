import type { CharacterSheetSlot } from '../../../src/shared/characterSheet';
import { CHARACTER_SHEET_MIN_PANELS_FOR_GENERATION } from '../../../src/shared/characterSheet';

export interface SheetGenerationLayout {
  ipKeys: [string, string, string, string];
  editKeys: [string, string, string];
  filledCount: number;
  hasFaceFront: boolean;
}

const FACE_FRONT_KEY = 'face_front';
const FACE_ANGLE_FALLBACKS = [
  'face_front',
  'face_three_quarter_left',
  'face_three_quarter_right',
  'face_profile_left',
  'face_profile_right',
  'face_looking_up',
  'face_looking_down',
];

function slotByKey(slots: CharacterSheetSlot[]): Map<string, CharacterSheetSlot> {
  return new Map(slots.filter((s) => s.cropRelPath && s.source !== 'empty').map((s) => [s.key, s]));
}

function pickFirst(map: Map<string, CharacterSheetSlot>, keys: string[]): CharacterSheetSlot | undefined {
  for (const key of keys) {
    const slot = map.get(key);
    if (slot) return slot;
  }
  return undefined;
}

function remainingFaceAngles(map: Map<string, CharacterSheetSlot>, used: Set<string>): CharacterSheetSlot[] {
  return FACE_ANGLE_FALLBACKS.filter((k) => !used.has(k))
    .map((k) => map.get(k))
    .filter((s): s is CharacterSheetSlot => Boolean(s))
    .sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
}

export function sheetToGenerationLayout(
  slots: CharacterSheetSlot[],
): SheetGenerationLayout | null {
  const map = slotByKey(slots);
  const filledCount = map.size;
  if (filledCount < CHARACTER_SHEET_MIN_PANELS_FOR_GENERATION) return null;

  const faceFront =
    map.get(FACE_FRONT_KEY) ??
    remainingFaceAngles(map, new Set())[0];
  if (!faceFront) return null;

  const used = new Set<string>([faceFront.key]);

  const ip2 =
    pickFirst(map, ['expr_neutral', 'expr_smile']) ??
    remainingFaceAngles(map, used)[0];
  if (ip2) used.add(ip2.key);

  const ip3 =
    pickFirst(map, ['expr_smile', 'expr_laugh']) ??
    remainingFaceAngles(map, used)[0];
  if (ip3) used.add(ip3.key);

  const ip4 =
    pickFirst(map, ['expr_laugh', 'expr_serious']) ??
    remainingFaceAngles(map, used)[0];
  if (ip4) used.add(ip4.key);

  const videoFallback = ['video_motion_1', 'video_motion_2']
    .map((k) => map.get(k))
    .filter((s): s is CharacterSheetSlot => Boolean(s));

  const edit1 =
    pickFirst(map, ['body_full_standing', 'body_upper_standing']) ?? videoFallback[0];
  const edit2 =
    pickFirst(map, ['body_upper_standing', 'body_seated']) ?? videoFallback[1] ?? videoFallback[0];
  const edit3 = pickFirst(map, ['body_seated']) ?? videoFallback[0];

  const ipKeys: [string, string, string, string] = [
    faceFront.key,
    ip2?.key ?? faceFront.key,
    ip3?.key ?? ip2?.key ?? faceFront.key,
    ip4?.key ?? ip3?.key ?? faceFront.key,
  ];
  const editKeys: [string, string, string] = [
    edit1?.key ?? faceFront.key,
    edit2?.key ?? edit1?.key ?? faceFront.key,
    edit3?.key ?? edit2?.key ?? faceFront.key,
  ];

  return {
    ipKeys,
    editKeys,
    filledCount,
    hasFaceFront: Boolean(map.get(FACE_FRONT_KEY) ?? faceFront),
  };
}

export function sheetLayoutMeetsMinimum(slots: CharacterSheetSlot[]): boolean {
  return sheetToGenerationLayout(slots) !== null;
}
