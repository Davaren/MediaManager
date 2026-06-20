export interface PhotoRatingSource {
  rating?: number | null;
}

export function photoMeetsRating(
  metadata: PhotoRatingSource | null | undefined,
  min?: number,
  max?: number,
): boolean {
  const rating = metadata?.rating;
  if (rating == null || !Number.isFinite(rating)) return false;
  if (min !== undefined && rating < min) return false;
  if (max !== undefined && rating > max) return false;
  return true;
}
