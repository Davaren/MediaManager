import type {
  CharacterSheetSlotCategory,
  CharacterSheetSlotDefinition,
} from '../../../src/shared/characterSheet';

export const CHARACTER_SHEET_SLOT_DEFINITIONS: CharacterSheetSlotDefinition[] = [
  {
    key: 'face_front',
    category: 'face_angle',
    label: 'Front',
    poseSpec: 'Head forward, eyes to camera, neutral expression',
  },
  {
    key: 'face_three_quarter_left',
    category: 'face_angle',
    label: '3/4 Left',
    poseSpec: 'Head turned 30° left, eyes toward camera',
  },
  {
    key: 'face_three_quarter_right',
    category: 'face_angle',
    label: '3/4 Right',
    poseSpec: 'Head turned 30° right, eyes toward camera',
  },
  {
    key: 'face_profile_left',
    category: 'face_angle',
    label: 'Profile Left',
    poseSpec: 'Full left profile, neutral',
  },
  {
    key: 'face_profile_right',
    category: 'face_angle',
    label: 'Profile Right',
    poseSpec: 'Full right profile, neutral',
  },
  {
    key: 'face_looking_up',
    category: 'face_angle',
    label: 'Looking Up',
    poseSpec: 'Head tilted back ~25°, eyes looking upward, chin and neck visible',
  },
  {
    key: 'face_looking_down',
    category: 'face_angle',
    label: 'Looking Down',
    poseSpec: 'Head tilted forward ~25°, eyes looking downward, brow and forehead visible',
  },
  {
    key: 'body_full_standing',
    category: 'body_pose',
    label: 'Full Standing',
    poseSpec: 'Full body, standing straight, arms slightly away from torso, front view',
  },
  {
    key: 'body_upper_standing',
    category: 'body_pose',
    label: 'Upper Standing',
    poseSpec: 'Waist-up, front, relaxed shoulders',
  },
  {
    key: 'body_seated',
    category: 'body_pose',
    label: 'Seated',
    poseSpec: 'Seated on stool, 3/4 view, hands on thighs',
  },
  {
    key: 'expr_neutral',
    category: 'expression',
    label: 'Neutral',
    poseSpec: 'Front portrait, relaxed face',
  },
  {
    key: 'expr_smile',
    category: 'expression',
    label: 'Smile',
    poseSpec: 'Front portrait, natural smile',
  },
  {
    key: 'expr_laugh',
    category: 'expression',
    label: 'Laugh',
    poseSpec: 'Front portrait, open smile / laugh',
  },
  {
    key: 'expr_serious',
    category: 'expression',
    label: 'Serious',
    poseSpec: 'Front portrait, serious / focused',
  },
  {
    key: 'video_motion_1',
    category: 'video',
    label: 'Video Motion 1',
    poseSpec: 'Stable mid-clip frame with clear face/body',
  },
  {
    key: 'video_motion_2',
    category: 'video',
    label: 'Video Motion 2',
    poseSpec: 'Stable mid-clip frame with clear face/body',
  },
];

export const CHARACTER_SHEET_STILL_SLOT_KEYS = CHARACTER_SHEET_SLOT_DEFINITIONS.filter(
  (s) => s.category !== 'video',
).map((s) => s.key);

export const CHARACTER_SHEET_VIDEO_SLOT_KEYS = CHARACTER_SHEET_SLOT_DEFINITIONS.filter(
  (s) => s.category === 'video',
).map((s) => s.key);

const slotByKey = new Map(CHARACTER_SHEET_SLOT_DEFINITIONS.map((s) => [s.key, s]));

export function getCharacterSheetSlotDefinition(key: string): CharacterSheetSlotDefinition | undefined {
  return slotByKey.get(key);
}

export function slotsForCategory(category: CharacterSheetSlotCategory): CharacterSheetSlotDefinition[] {
  return CHARACTER_SHEET_SLOT_DEFINITIONS.filter((s) => s.category === category);
}

export function createEmptySheetSlots(): Array<{
  key: string;
  category: CharacterSheetSlotCategory;
  label: string;
  source: 'empty';
}> {
  return CHARACTER_SHEET_SLOT_DEFINITIONS.map((def) => ({
    key: def.key,
    category: def.category,
    label: def.label,
    source: 'empty' as const,
  }));
}
