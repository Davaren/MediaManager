/** Client-safe slot layout keys (mirrors server/core/ai/characterSheetSlots.ts). */
export const CHARACTER_SHEET_FACE_SLOT_KEYS = [
  'face_front',
  'face_three_quarter_left',
  'face_three_quarter_right',
  'face_profile_left',
  'face_profile_right',
  'face_looking_up',
  'face_looking_down',
] as const;

export const CHARACTER_SHEET_BODY_SLOT_KEYS = [
  'body_full_standing',
  'body_upper_standing',
  'body_seated',
] as const;

export const CHARACTER_SHEET_EXPRESSION_SLOT_KEYS = [
  'expr_neutral',
  'expr_smile',
  'expr_laugh',
  'expr_serious',
] as const;

export const CHARACTER_SHEET_VIDEO_SLOT_KEYS = ['video_motion_1', 'video_motion_2'] as const;

export const CHARACTER_SHEET_SLOT_LABELS: Record<string, string> = {
  face_front: 'Front',
  face_three_quarter_left: '3/4 Left',
  face_three_quarter_right: '3/4 Right',
  face_profile_left: 'Profile Left',
  face_profile_right: 'Profile Right',
  face_looking_up: 'Looking Up',
  face_looking_down: 'Looking Down',
  body_full_standing: 'Full Standing',
  body_upper_standing: 'Upper Standing',
  body_seated: 'Seated',
  expr_neutral: 'Neutral',
  expr_smile: 'Smile',
  expr_laugh: 'Laugh',
  expr_serious: 'Serious',
  video_motion_1: 'Video Motion 1',
  video_motion_2: 'Video Motion 2',
};
