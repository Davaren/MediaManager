import type { FaceRecord } from '../../../src/shared/types';

export type PoseYawBucket =
  | 'front'
  | 'three_quarter_left'
  | 'three_quarter_right'
  | 'profile_left'
  | 'profile_right';

export type PosePitchBucket = 'level' | 'looking_up' | 'looking_down';

export type BodyStanceBucket = 'standing_full' | 'upper_body' | 'seated' | 'other';

export type ExpressionBucket = 'neutral' | 'smile' | 'laugh' | 'serious' | 'unknown';

export interface PoseEstimateResult {
  yaw: PoseYawBucket;
  pitch: PosePitchBucket;
  body: BodyStanceBucket;
  expression: ExpressionBucket;
}

/** Heuristic pose labels from face box geometry when ComfyUI pose estimation is disabled. */
export function estimatePoseFromFaceBox(face: FaceRecord): PoseEstimateResult {
  const cx = face.box.x + face.box.w / 2;
  const cy = face.box.y + face.box.h / 2;
  const area = face.box.w * face.box.h;

  let yaw: PoseYawBucket = 'front';
  if (cx < 0.32) yaw = 'profile_left';
  else if (cx < 0.42) yaw = 'three_quarter_left';
  else if (cx > 0.68) yaw = 'profile_right';
  else if (cx > 0.58) yaw = 'three_quarter_right';

  let pitch: PosePitchBucket = 'level';
  if (cy < 0.32) pitch = 'looking_up';
  else if (cy > 0.42) pitch = 'looking_down';

  let body: BodyStanceBucket = 'other';
  if (area < 0.06) body = 'standing_full';
  else if (area < 0.14) body = 'upper_body';
  else body = 'seated';

  return { yaw, pitch, body, expression: 'unknown' };
}

export function poseLabelFromEstimate(result: PoseEstimateResult): string {
  return `${result.yaw}_${result.pitch}`;
}
