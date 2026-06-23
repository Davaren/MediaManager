import { z } from 'zod';

const personMatchSchema = z.enum(['any', 'all']).optional();
const kindSchema = z.enum(['all', 'photo', 'video', 'audio']).optional();
const sortSchema = z.enum(['date-desc', 'date-asc', 'name', 'rating-desc']).optional();
const tagMatchSchema = z.enum(['any', 'all']).optional();
const backupSourceSchema = z.enum(['camera', 'messages', 'music']).optional();
const referenceSourceSchema = z.enum(['auto', 'avatar', 'photo']).optional();
const referencePickSchema = z.enum(['first', 'last']).optional();
const organizePatternSchema = z.enum(['year', 'year-month', 'year-month-day', 'type']).optional();

const analysisStepsSchema = z
  .object({
    faceDetection: z.boolean().optional(),
    faceEmbeddings: z.boolean().optional(),
    sceneTags: z.boolean().optional(),
    captions: z.boolean().optional(),
  })
  .optional();

export const queryLibraryArgsSchema = z.object({
  mode: z.enum(['browse', 'count', 'sample']).optional(),
  kind: kindSchema,
  count: z.number().optional(),
  search: z.string().optional(),
  personNames: z.array(z.string()).optional(),
  personIds: z.array(z.string()).optional(),
  personMatch: personMatchSchema,
  excludePersonNames: z.array(z.string()).optional(),
  excludePersonIds: z.array(z.string()).optional(),
  mappedPeopleCount: z.number().int().min(1).max(20).optional(),
  minRating: z.number().int().min(1).max(5).optional(),
  maxRating: z.number().int().min(1).max(5).optional(),
  tagMatch: tagMatchSchema,
  captionSearch: z.string().optional(),
  captionTagOr: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  hasFaces: z.boolean().optional(),
  locationIds: z.array(z.string()).optional(),
  backupSource: backupSourceSchema,
  sort: sortSchema,
  limit: z.number().optional(),
  offset: z.number().optional(),
  nsfwOnly: z.boolean().optional(),
  hideNsfw: z.boolean().optional(),
  groupBy: z.enum(['none', 'year', 'month', 'day', 'type', 'country', 'city']).optional(),
  placeIds: z.array(z.string()).optional(),
  placeSearch: z.string().optional(),
  hasGeo: z.boolean().optional(),
  geoBounds: z
    .object({
      north: z.number(),
      south: z.number(),
      east: z.number(),
      west: z.number(),
    })
    .optional(),
  clearDate: z.boolean().optional(),
  date: z.string().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  year: z.number().optional(),
  month: z.number().optional(),
  relativeDate: z.string().optional(),
});

export const describeMediaArgsSchema = z.object({
  photoId: z.string(),
  mode: z.enum(['describe', 'similar']),
  threshold: z.number().optional(),
});

export const generateMediaArgsSchema = z.object({
  kind: z.enum(['image', 'video']),
  prompt: z.string(),
  personId: z.string().optional(),
  personNames: z.array(z.string()).optional(),
  referenceSource: referenceSourceSchema,
  referencePhotoId: z.string().optional(),
  referencePhotoIds: z.array(z.string()).max(7).optional(),
  referenceGeneratedImage: z.boolean().optional(),
  referencePick: referencePickSchema,
  year: z.number().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  relativeDate: z.string().optional(),
  search: z.string().optional(),
});

export const libraryActionArgsSchema = z.object({
  action: z.enum(['plan', 'scanDuplicates', 'analyze', 'applyOrganize']),
  locationIds: z.array(z.string()).optional(),
  photoIds: z.array(z.string()).optional(),
  pattern: organizePatternSchema,
  cleanupEmptyDirs: z.boolean().optional(),
  includeSimilar: z.boolean().optional(),
  threshold: z.number().optional(),
  steps: analysisStepsSchema,
  facesOnly: z.boolean().optional(),
  force: z.boolean().optional(),
});

export const listLibraryArgsSchema = z.object({
  what: z.enum(['people', 'locations']),
});

/** Models often send "Sarah" instead of ["Sarah"] for array fields. */
export function coerceAgentToolArgs(args: unknown): Record<string, unknown> {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    return {};
  }
  const out = { ...(args as Record<string, unknown>) };

  const toStringArray = (value: unknown): string[] | undefined => {
    if (Array.isArray(value)) {
      const items = value
        .flatMap((entry) => toStringArray(entry) ?? [])
        .map((v) => v.trim())
        .filter(Boolean);
      return items.length > 0 ? items : undefined;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!trimmed) return undefined;
      if (trimmed.startsWith('[')) {
        try {
          const parsed = JSON.parse(trimmed) as unknown;
          const fromJson = toStringArray(parsed);
          if (fromJson?.length) return fromJson;
        } catch {
          // fall through
        }
      }
      if (trimmed.includes(',')) {
        const items = trimmed
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean);
        return items.length > 0 ? items : undefined;
      }
      return [trimmed];
    }
    return undefined;
  };

  for (const key of ['personNames', 'personIds', 'tags', 'locationIds', 'photoIds'] as const) {
    const coerced = toStringArray(out[key]);
    if (coerced) out[key] = coerced;
  }

  if (typeof out.personName === 'string' && out.personName.trim()) {
    const singular = out.personName.trim();
    if (!toStringArray(out.personNames)?.length) {
      out.personNames = [singular];
    }
    delete out.personName;
  }

  if (typeof out.referenceGeneratedImage === 'string') {
    const flag = out.referenceGeneratedImage.trim().toLowerCase();
    if (flag === 'true') out.referenceGeneratedImage = true;
    else if (flag === 'false') out.referenceGeneratedImage = false;
  }

  if (typeof out.year === 'string' && /^\d{4}$/.test(out.year.trim())) {
    out.year = Number(out.year.trim());
  }
  if (typeof out.month === 'string' && /^(?:[1-9]|1[0-2])$/.test(out.month.trim())) {
    out.month = Number(out.month.trim());
  }
  if (typeof out.count === 'string' && /^\d+$/.test(out.count.trim())) {
    out.count = Number(out.count.trim());
  }

  return out;
}

export type QueryLibraryArgs = z.infer<typeof queryLibraryArgsSchema>;
export type DescribeMediaArgs = z.infer<typeof describeMediaArgsSchema>;
export type GenerateMediaArgs = z.infer<typeof generateMediaArgsSchema>;
export type LibraryActionArgs = z.infer<typeof libraryActionArgsSchema>;
export type ListLibraryArgs = z.infer<typeof listLibraryArgsSchema>;
