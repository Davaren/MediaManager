/** Default pool size — only the N most recent in-scope photos are candidates (date-desc). */
export const CHARACTER_SHEET_DEFAULT_RECENT_PHOTO_LIMIT = 50;

/** Minimum filled panels required before zero-selection uses sheet (else fall back to auto-pick). */
export const CHARACTER_SHEET_MIN_PANELS_FOR_GENERATION = 4;

export type CharacterSheetBuildMode = 'library_only' | 'ai_normalized';

export type CharacterSheetSlotCategory = 'face_angle' | 'body_pose' | 'expression' | 'video';

export type CharacterSheetSlotSource = 'library' | 'ai_normalized' | 'video_frame';

export type CharacterSheetEraKey =
  | 'recent'
  | `year-${number}`
  | `range-${string}`
  | `custom-${string}`;

export interface CharacterSheetSamplingOptions {
  recentPhotoLimit?: number;
  year?: number;
  dateFrom?: string;
  dateTo?: string;
  label?: string;
}

export interface CharacterSheetNormalizationOptions {
  fillMissingOnly?: boolean;
  minLibraryConfidence?: number;
  backdrop?: 'neutral_gray' | 'white';
  clothingPreset?: 'form_fitting_neutral' | 'minimal_athletic';
  styleNotes?: string;
  workflowPreset?: string;
  seedBase?: number;
  categoryWorkflows?: Partial<
    Record<
      CharacterSheetSlotCategory,
      { workflowPreset?: string; customWorkflowPath?: string; nodeMapping?: Record<string, string> }
    >
  >;
}

export interface CharacterSheetBuildRequest {
  buildMode: CharacterSheetBuildMode;
  sampling?: CharacterSheetSamplingOptions;
  normalization?: CharacterSheetNormalizationOptions;
  customSlug?: string;
  replaceExisting?: boolean;
  preserveManualSlots?: boolean;
}

export interface CharacterSheetNormalizeRequest {
  normalization?: CharacterSheetNormalizationOptions;
  useCurrentSlots?: boolean;
  fillMissingOnly?: boolean;
}

export interface CharacterSheetSlotAssignRequest {
  photoId: string;
  faceId?: string;
  videoTimestampMs?: number;
}

export interface CharacterSheetSlot {
  key: string;
  category: CharacterSheetSlotCategory;
  label: string;
  photoId?: string;
  faceId?: string;
  videoTimestampMs?: number;
  poseLabel?: string;
  cropRelPath?: string;
  source: CharacterSheetSlotSource | 'empty';
  autoMatched?: boolean;
  confidence?: number;
  generationJobId?: string;
  normalizePrompt?: string;
  needsRebuild?: boolean;
}

export interface PersonCharacterReferenceSheet {
  personId: string;
  eraKey: CharacterSheetEraKey;
  version: 1;
  buildMode: CharacterSheetBuildMode;
  sampling: CharacterSheetSamplingOptions;
  normalization?: CharacterSheetNormalizationOptions;
  updatedAt: number;
  slots: CharacterSheetSlot[];
}

export interface PersonCharacterSheetManifestEntry {
  eraKey: CharacterSheetEraKey;
  label: string;
  buildMode: CharacterSheetBuildMode;
  sampling: CharacterSheetSamplingOptions;
  updatedAt: number;
  slotFillCount: number;
}

export interface PersonCharacterSheetManifest {
  personId: string;
  activeEraKey?: CharacterSheetEraKey;
  revision?: number;
  sheets: PersonCharacterSheetManifestEntry[];
}

export interface CharacterSheetSlotDefinition {
  key: string;
  category: CharacterSheetSlotCategory;
  label: string;
  poseSpec: string;
}

export interface CharacterSheetBuildResult {
  eraKey: CharacterSheetEraKey;
  sheet: PersonCharacterReferenceSheet;
  warnings?: string[];
}

export interface CharacterSheetNormalizeTaskResult {
  taskId: string;
}

export interface CharacterSheetNormalizeProgress {
  taskId: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  done: number;
  total: number;
  currentSlotKey?: string;
  error?: string;
}

export interface CharacterSheetExportResult {
  path: string;
}

export interface CharacterSheetSettings {
  defaultBuildMode?: CharacterSheetBuildMode;
  defaultSampling?: CharacterSheetSamplingOptions;
  defaultNormalization?: CharacterSheetNormalizationOptions;
  poseEstimationEnabled?: boolean;
  categoryWorkflows?: CharacterSheetNormalizationOptions['categoryWorkflows'];
}
