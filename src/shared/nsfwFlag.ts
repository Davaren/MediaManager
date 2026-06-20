export const NSFW_SUGGESTED_TAG = 'nsfw';

export function photoHasNsfwTag(
  metadataTags: string[] = [],
  sceneTags: string[] = [],
  extraTags: string[] = [],
): boolean {
  const all = [...metadataTags, ...sceneTags, ...extraTags].map((t) => t.toLowerCase());
  return all.includes(NSFW_SUGGESTED_TAG);
}
