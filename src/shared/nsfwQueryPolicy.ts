import type { PhotosQueryOptions, Settings } from './types';

/** Server- or mobile-resolved query options after applying persisted NSFW policy. */
export type NsfwResolvedPhotosQueryOptions = PhotosQueryOptions & { hideNsfw?: boolean };

/** Apply persisted General settings NSFW policy to a photo query. */
export function applyNsfwPolicyFromSettings(
  options: PhotosQueryOptions,
  settings: Pick<Settings, 'hideNsfw'>,
): NsfwResolvedPhotosQueryOptions {
  if (options.nsfwOnly) return { ...options };
  if (settings.hideNsfw !== false) return { ...options, hideNsfw: true };
  return { ...options };
}
