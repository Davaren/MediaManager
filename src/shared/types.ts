export type ThemePreference = 'system' | 'light' | 'dark';

export type { CaptureConfidence, CaptureSource } from './captureTaken';

export type LocationKind =
  | 'folder'
  | 'ios-backup'
  | 'android-backup'
  | 'takeout-backup'
  | 'smart-switch-backup'
  | 'icloud-backup';

export type BackupMediaSource = 'camera' | 'messages' | 'music';

export interface ManagedLocation {
  id: string;
  path: string;
  addedAt: number;
  /** Set when this backup was discovered inside a scanned folder. */
  parentId?: string;
  kind?: LocationKind;
  label?: string;
  backupMeta?: {
    encrypted?: boolean;
    deviceName?: string;
    /** Resolved person name when detectable from backup metadata or contacts. */
    ownerName?: string;
    /** Plist phone number used for contact-based owner lookup. */
    ownerPhone?: string;
    productVersion?: string;
    lastBackupDate?: string;
    /** Last system-generated label; cleared when the user renames the location. */
    autoLabel?: string;
    /** When true, scans do not overwrite location.label. */
    labelCustomized?: boolean;
    locked?: boolean;
    /** Detected backup handler (persisted after scan/unlock). */
    handlerId?: BackupHandlerId;
    /** When handler/schema detection last ran. */
    detectedAt?: number;
    /** Resolved SQLite schema handler id per phone DB category. */
    phoneSchemas?: Partial<Record<PhoneDbKey, string>>;
    /** iOS manifest format when kind is ios-backup. */
    manifestFormat?: IosManifestFormat;
    /** Android .ab header version byte when kind is android-backup. */
    abVersion?: number;
  };
}

export type BackupHandlerId =
  | 'ios-manifest-db'
  | 'ios-manifest-mbdb'
  | 'ios-manifest-mdinfo'
  | 'ios-manifest-mdbackup'
  | 'android-ab'
  | 'android-folder'
  | 'google-takeout'
  | 'samsung-smart-switch'
  | 'icloud-backup';

export type PhonePlatformId = 'ios' | 'android';

export type PhoneDbKey =
  | 'sms'
  | 'contacts'
  | 'calendar'
  | 'notes'
  | 'mail'
  | 'call-history'
  | 'voicemail'
  | 'browser-history';

export type IosManifestFormat = 'db' | 'mbdb' | 'mdinfo' | 'mdbackup';

export type MediaKind = 'photo' | 'video' | 'audio';

export type LivePhotoRole = 'primary' | 'companion';

/** Lightweight catalog entry for renderer — no path or hashes. */
export interface PhotoSummary {
  id: string;
  name: string;
  ext: string;
  kind: MediaKind;
  size: number;
  mtimeMs: number;
  /** File creation time when available from the filesystem. */
  birthtimeMs?: number;
  locationId: string;
  width?: number;
  height?: number;
  durationMs?: number;
  /** True when a non-destructive edit project exists for this photo. */
  hasEdits?: boolean;
  /** Edit project save time — used to bust thumbnail caches after edits. */
  editUpdatedAt?: number;
  /** User-editable metadata stored in the app sidecar. */
  metadata?: PhotoMetadata;
  /** Compact AI analysis summary for grid badges. */
  analysis?: PhotoAnalysisSummary;
  /** Origin within a phone backup (camera roll vs messages). */
  backupSource?: BackupMediaSource;
  /** True when indexed from a read-only phone backup location. */
  fromBackup?: boolean;
  /** Primary still in a Live Photo pair, or embedded Android motion photo. */
  isLivePhoto?: boolean;
  livePhotoRole?: LivePhotoRole;
  livePhotoCompanionId?: string;
  /** GPS-derived place summary for grid grouping and search. */
  geo?: PhotoGeoSummary;
  /** Indexed capture date from catalog — used for sort and display. */
  captureTakenMs?: number | null;
  captureSource?: CaptureSource;
  captureConfidence?: CaptureConfidence;
}

/** Geographic place summary attached to a photo (from EXIF GPS + reverse geocoding). */
export interface PhotoGeoSummary {
  latitude: number;
  longitude: number;
  country?: string;
  city?: string;
  displayName?: string;
  placeId?: string;
}

/** User-editable metadata (stored in app data; optionally embedded in files). */
export interface PhotoMetadata {
  caption?: string;
  tags?: string[];
  /** 1–5 stars; omit when unrated. */
  rating?: number;
  notes?: string;
  /** User override for capture / event date. */
  dateTakenMs?: number;
  /** User override for GPS latitude. */
  gpsLatitude?: number;
  /** User override for GPS longitude. */
  gpsLongitude?: number;
  /** When true, user explicitly removed GPS; blocks EXIF re-import. */
  gpsCleared?: boolean;
  updatedAt?: number;
}

export type PhotoMetadataUpdate = Partial<{
  caption: string;
  tags: string[];
  rating: number | null;
  notes: string;
  dateTakenMs: number | null;
  gpsLatitude: number | null;
  gpsLongitude: number | null;
  gpsCleared: boolean;
}>;

export interface BackupRef {
  fileID: string;
  relativePath: string;
  domain: string;
  source?: BackupMediaSource;
  messageContext?: {
    dateMs?: number;
    handle?: string;
    isFromMe?: boolean;
    messageId?: number;
    chatId?: number;
    attachmentId?: number;
  };
  /** Binary plist from Manifest.db Files.file column (encryption metadata). */
  fileBlob?: Buffer | null;
  /** Manifest.mbdb encryption metadata (legacy backups). */
  protectionClass?: number;
  wrappedKeyB64?: string;
}

/** Full record kept in the main-process index. */
export interface PhotoRecord {
  id: string;
  path: string;
  locationId: string;
  name: string;
  ext: string;
  kind: MediaKind;
  size: number;
  mtimeMs: number;
  /** File creation time when available from the filesystem. */
  birthtimeMs?: number;
  width?: number;
  height?: number;
  durationMs?: number;
  backupRef?: BackupRef;
  /** Cached Apple ContentIdentifier used to pair Live Photo still + motion file. */
  livePhotoContentId?: string;
  isLivePhoto?: boolean;
  livePhotoRole?: LivePhotoRole;
  livePhotoCompanionId?: string;
  /** Indexed capture date (ms) — from catalog row when loaded from SQLite. */
  captureTakenMs?: number | null;
  captureSource?: CaptureSource;
  captureConfidence?: CaptureConfidence;
}

export type SortMode = 'date-desc' | 'date-asc' | 'name' | 'rating-desc';
export type GroupBy = 'none' | 'year' | 'month' | 'day' | 'type' | 'country' | 'city';

export interface GeoBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}
export type KindFilter = 'all' | 'photo' | 'video' | 'audio';

export type PersonMatchMode = 'any' | 'all';

export type BackupSourceFilter = 'all' | 'camera' | 'messages' | 'music';

export interface PhotosQueryOptions {
  locationIds?: string[];
  kind?: KindFilter;
  sort?: SortMode;
  groupBy?: GroupBy;
  photoIds?: string[];
  /** Filter backup-sourced photos by origin (camera roll vs messages). */
  backupSource?: BackupSourceFilter;
  /** Filter to photos containing all of these tags (metadata, AI-suggested, and scene). */
  tags?: string[];
  /** Filter to photos containing faces assigned to these people. */
  personIds?: string[];
  /** When multiple personIds: 'any' = OR (default), 'all' = every person in same photo. */
  personMatch?: 'any' | 'all';
  /** Exclude photos that contain any of these assigned people. */
  excludePersonIds?: string[];
  /** Exact distinct assigned people on photo. */
  mappedPeopleCount?: number;
  /** Minimum star rating (1–5, inclusive). */
  minRating?: number;
  /** Maximum star rating (1–5, inclusive). */
  maxRating?: number;
  /** When multiple tags: 'all' = AND (default), 'any' = OR. */
  tagMatch?: 'any' | 'all';
  /** Search caption/notes only (not filename/tags). */
  captionSearch?: string;
  /** When captionSearch and tags are both set, union hits instead of intersecting. */
  captionTagOr?: boolean;
  /** When true, only photos with at least one detected face. */
  hasFaces?: boolean;
  /** When true, only photos flagged NSFW. Overrides server hideNsfw setting for this request. */
  nsfwOnly?: boolean;
  /** Case-insensitive substring search across name, metadata, tags, captions, and people. */
  search?: string;
  /** Inclusive lower bound on capture date (start of local day, ms). */
  dateFromMs?: number;
  /** Inclusive upper bound on capture date (end of local day, ms). */
  dateToMs?: number;
  /** Filter by cached geo_places record ids. */
  placeIds?: string[];
  /** Substring match on country, city, or display name. */
  placeSearch?: string;
  /** When true, only geotagged photos; when false, only photos without GPS. */
  hasGeo?: boolean;
  /** Bounding box filter (map viewport). */
  geoBounds?: GeoBounds;
  /** Max photos returned (flat window after filter/sort). */
  limit?: number;
  /** Skip this many photos after filter/sort (for pagination). */
  offset?: number;
  /** When true (default), hide Live Photo companion motion files from results. */
  hideLivePhotoCompanions?: boolean;
}

export interface PhotoSection {
  title: string;
  photos: PhotoSummary[];
}

export interface SectionBoundary {
  flatOffset: number;
  title: string;
}

export interface PhotosSnapshotResult {
  total: number;
  sectionBoundaries: SectionBoundary[];
  /** Omitted when server uses offset paging (SQLite catalog). */
  sortedIds?: string[];
}

export interface PhotosBootstrapResult {
  total: number;
  sectionBoundaries: SectionBoundary[];
  page: { offset: number; ids: string[]; photos: PhotoSummary[] };
}

export interface PhotosIndicesResult {
  indices: Record<string, number>;
}

export type PhotoChangeScope =
  | 'metadata'
  | 'edit-overlay'
  | 'pixels'
  | 'geometry'
  | 'move'
  | 'remove';

export interface PhotosSyncResult {
  revision: number;
  added: PhotoSummary[];
  updated: PhotoSummary[];
  removed: string[];
  changeHints?: Partial<Record<string, PhotoChangeScope[]>>;
  /** When true, clients should drop all cached photo queries instead of applying removed ids. */
  resetCache?: boolean;
}

export interface AiSyncResult {
  revision: number;
  updated: PhotoSummary[];
}

export interface PhotosQueryResult {
  sections: PhotoSection[];
  total: number;
  hasMore: boolean;
  offset: number;
  sectionBoundaries: SectionBoundary[];
}

// ---------- Image editor ----------

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'lighter'
  | 'reflect'
  | 'glow'
  | 'xor';

export interface LayerMeta {
  id: string;
  name: string;
  opacity: number;
  blendMode: BlendMode;
  visible: boolean;
}

export interface EditorProject {
  photoId: string;
  width: number;
  height: number;
  layers: LayerMeta[];
  activeLayerId: string;
  updatedAt: number;
}

export interface EditorLayerPayload {
  id: string;
  /** PNG bytes as base64 */
  pngBase64: string;
}

export interface EditorSavePayload {
  project: EditorProject;
  layers: EditorLayerPayload[];
  /** Flattened render PNG as base64 */
  renderBase64: string;
}

export interface EditorLoadResult {
  project: EditorProject;
  layers: EditorLayerPayload[];
}

export type ExportFormat = 'jpg' | 'png' | 'webp';
export type ExportMode = 'copy' | 'overwrite';
export type RotateDirection = 'cw' | 'ccw';

export interface ExportOptions {
  photoId: string;
  /** Flattened image PNG as base64 */
  imageBase64: string;
  width: number;
  height: number;
  format: ExportFormat;
  quality: number;
  mode: ExportMode;
}

export interface ExportResult {
  path: string;
  photoId: string;
  mode: ExportMode;
}

export interface DownloadPhotosResult {
  saved: string[];
  failed: { id: string; error: string }[];
}

export type FaceTier = 'essential' | 'enhanced' | 'cloud';
export type CloudFaceProvider = 'aws-rekognition' | 'azure-face';
export type CaptionProvider = 'none' | 'remote';
export type AgentProvider = 'none' | 'remote' | 'embedded';
export type RemoteLlmPreset = 'ollama' | 'openai' | 'openrouter' | 'grok' | 'custom';
export type LikenessPreset = 'strict' | 'balanced' | 'lenient' | 'custom';

export type AutoAssignPreset = 'strict' | 'balanced' | 'lenient' | 'custom';

export interface RemoteLlmPresetConfig {
  id: RemoteLlmPreset;
  label: string;
  /** Short summary shown when this preset is selected. */
  description?: string;
  baseUrl: string;
  /** Text model for caption formatting (Ollama step 2) or multimodal captions (cloud). */
  defaultCaptionModel: string;
  /** @deprecated Use defaultCaptionModel */
  defaultModel?: string;
  /** Local vision model for Ollama /api/chat (separate from caption model). */
  defaultVisionModel?: string;
  /** Suggested agent model when enabling Library Assistant (not auto-applied). */
  defaultAgentModel?: string;
  /** Hint under the caption model field. */
  captionModelHint?: string;
  /** @deprecated Use captionModelHint */
  modelHint?: string;
  /** Hint under the vision model field (Ollama only). */
  visionModelHint?: string;
  /** Hint under the agent model field. */
  agentModelHint?: string;
  extraHeaders?: Record<string, string>;
}

export function presetCaptionModel(config: RemoteLlmPresetConfig): string {
  return config.defaultCaptionModel || config.defaultModel || '';
}

export function presetCaptionModelHint(config: RemoteLlmPresetConfig): string | undefined {
  return config.captionModelHint ?? config.modelHint;
}

export interface AiSettings {
  autoAnalyzeOnScan: boolean;
  /** @deprecated Use captionProvider */
  useOllamaWhenAvailable?: boolean;
  faceTier: FaceTier;
  cloudFaceProvider: CloudFaceProvider;
  captionProvider: CaptionProvider;
  remoteLlmPreset?: RemoteLlmPreset;
  remoteLlmBaseUrl: string;
  /** Text model for caption formatting or cloud multimodal captions. */
  remoteLlmCaptionModel: string;
  /** @deprecated Use remoteLlmCaptionModel — kept in sync by migration. */
  remoteLlmModel?: string;
  /** Vision model for Ollama image understanding (/api/chat). */
  remoteLlmVisionModel?: string;
  /** Text model for Library Assistant (never used during batch analyze). */
  remoteLlmAgentModel?: string;
  agentProvider: AgentProvider;
  /** Per-tool enable flags for Library Assistant. Omitted keys use catalog defaults. */
  agentEnabledTools?: Partial<Record<import('./agentTools').AgentToolId, boolean>>;
  /** User-editable instructions for what to describe; output format is appended at call time. */
  captionPrompt?: string;
  /** User-editable behavioral instructions for Library Assistant; tools and library context are appended at call time. */
  agentPrompt?: string;
  remoteLlmApiKey?: string;
  /** True when a key is stored server-side but omitted from client responses. */
  hasRemoteLlmApiKey?: boolean;
  remoteLlmExtraHeaders?: Record<string, string>;
  /** Per-capability enable flags. Omitted keys use catalog defaults / legacy derivation. */
  aiCapabilities?: Partial<Record<import('./aiCapabilities').AiCapabilityId, boolean>>;
  /** Provider connections for assistant modalities (chat, image, tts, voice). */
  aiModalityProviders?: Partial<
    Record<
      Exclude<import('./aiProviders').AiModality, 'captioning'>,
      import('./aiProviders').AiModalityConfig
    >
  >;
  /** Dedicated captioning settings (separate from chat). */
  captioning?: import('./aiProviders').AiCaptioningSettings;
  /** TTS voice id when using xAI (eve, ara, rex, sal, leo). */
  xaiTtsVoiceId?: string;
  /** Automatically speak assistant replies when TTS is enabled. */
  assistantAutoSpeak?: boolean;
  /** Default video length (seconds) for xAI Grok Imagine video generation. */
  xaiVideoDuration?: number;
  /** Default aspect ratio for xAI video generation (e.g. 16:9, 9:16, 1:1). */
  xaiVideoAspectRatio?: string;
  /** Default resolution for xAI video generation (480p, 720p). */
  xaiVideoResolution?: string;
  /** @deprecated Use remoteLlmPreset */
  openAiCompatiblePreset?: RemoteLlmPreset;
  /** @deprecated Use remoteLlmBaseUrl */
  ollamaBaseUrl?: string;
  /** @deprecated Use remoteLlmModel */
  ollamaModel?: string;
  /** @deprecated Use remoteLlmBaseUrl */
  openAiBaseUrl?: string;
  /** @deprecated Use remoteLlmModel */
  openAiModel?: string;
  /** @deprecated Use remoteLlmApiKey */
  openAiApiKey?: string;
  awsRegion?: string;
  awsAccessKeyId?: string;
  awsSecretAccessKey?: string;
  awsRekognitionCollectionId?: string;
  azureFaceEndpoint?: string;
  azureFaceApiKey?: string;
  azurePersonGroupId?: string;
  faceTierUserOverride?: boolean;
  captionProviderUserOverride?: boolean;
  minSceneTagConfidence: number;
  /** Likeness preset for face matching and clustering (custom uses explicit thresholds below). */
  likenessPreset?: LikenessPreset;
  /** Min cosine similarity to suggest a known person during face review. */
  faceMatchMinScore?: number;
  /** Min gap between best and second-best person match. */
  faceMatchMinMargin?: number;
  /** When true, analysis auto-assigns known people (off by default). */
  faceAutoAssignEnabled?: boolean;
  /** Auto-assign preset for min score/margin (custom uses explicit thresholds below). */
  faceAutoAssignPreset?: AutoAssignPreset;
  /** Min cosine similarity for auto-assign when enabled. */
  faceAutoAssignMinScore?: number;
  /** Min gap between best and second-best match for auto-assign (separate from review margin). */
  faceAutoAssignMinMargin?: number;
  /** Min cosine similarity to group unknown faces into clusters. */
  faceClusterThreshold?: number;
  /** When true, auto-create placeholder persons after analysis (off by default). */
  facePlaceholderAutoCreate?: boolean;
  /** Max photos analyzed concurrently (1–4). Default from hardware profile when unset. */
  analyzeParallelism?: number;
  /** Log per-step analyze timings to the server console. */
  debugAnalysisTiming?: boolean;
  /** Default analysis steps for batch analyze (overridable per run in the Analyze wizard). */
  analysisSteps?: Partial<AnalysisSteps>;
  /** When true, classify photos for NSFW content during analysis. */
  nsfwCheckEnabled?: boolean;
  /** Confidence threshold for dedicated/CLIP NSFW classifiers (0–1). */
  nsfwThreshold?: number;
  /** How videos are analyzed for faces during batch AI analyze. */
  videoFaceMode?: VideoFaceMode;
  /** Character reference sheet defaults (build mode, sampling, normalization). */
  characterSheet?: import('./characterSheet').CharacterSheetSettings;
}

export type VideoFaceMode = 'off' | 'poster' | 'multi_sample';

export interface AnalysisSteps {
  faceDetection: boolean;
  faceEmbeddings: boolean;
  sceneTags: boolean;
  captions: boolean;
}

export const DEFAULT_ANALYSIS_STEPS: AnalysisSteps = {
  faceDetection: true,
  faceEmbeddings: true,
  sceneTags: true,
  captions: true,
};

export const FACE_API_EMBEDDING_VERSION = 1;
export const AURAFACE_EMBEDDING_VERSION = 2;
export const CLOUD_FACE_EMBEDDING_VERSION = 3;
/** Stored on faces when detection ran without embedding (recognition skipped). */
export const DETECTION_ONLY_EMBEDDING_VERSION = 0;
/** @deprecated Use AURAFACE_EMBEDDING_VERSION */
export const CURRENT_EMBEDDING_VERSION = AURAFACE_EMBEDDING_VERSION;

export const DEFAULT_FACE_MATCH_MIN_SCORE = 0.45;
export const DEFAULT_FACE_MATCH_MIN_MARGIN = 0.1;
export const DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE = 0.55;
export const DEFAULT_FACE_AUTO_ASSIGN_MIN_MARGIN = 0.18;
export const DEFAULT_CLUSTER_THRESHOLD = 0.55;

/** Below this intra-cluster similarity, face review warns the cluster may be mixed. */
export const LOW_CLUSTER_COHESION_THRESHOLD = 0.52;

export const REMOTE_LLM_PRESETS: RemoteLlmPresetConfig[] = [
  {
    id: 'ollama',
    label: 'Ollama (local)',
    description: 'Runs captions locally via Ollama — no API key required.',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultCaptionModel: 'llama3.2',
    defaultVisionModel: 'llama3.2-vision',
    defaultAgentModel: 'qwen3.6',
    captionModelHint: 'Preferred: llama3.2 — formats captions and tags from the vision description.',
    visionModelHint:
      'Preferred: llama3.2-vision or qwen2.5vl:7b. Fallback: llava or moondream (faster, less accurate).',
    agentModelHint:
      'Suggested: qwen3.6 — used only for Library Assistant, not during batch analyze.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    description: 'OpenAI-compatible API with built-in vision.',
    baseUrl: 'https://api.openai.com/v1',
    defaultCaptionModel: 'gpt-4o-mini',
    defaultAgentModel: 'gpt-4o-mini',
    captionModelHint: 'Preferred: gpt-4o-mini — vision and captions in one model.',
    agentModelHint: 'Any capable chat model (e.g. gpt-4o-mini).',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    description: 'Route to many hosted models through one API.',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultCaptionModel: 'openai/gpt-4o-mini',
    defaultAgentModel: 'openai/gpt-4o-mini',
    captionModelHint: 'Preferred: openai/gpt-4o-mini or another vision-capable chat model.',
    agentModelHint: 'Any capable chat model routed through OpenRouter.',
    extraHeaders: {
      'HTTP-Referer': 'https://mediamanager.app',
      'X-Title': 'Media Manager',
    },
  },
  {
    id: 'grok',
    label: 'Grok (xAI)',
    description: 'xAI vision API for image understanding and captions.',
    baseUrl: 'https://api.x.ai/v1',
    defaultCaptionModel: 'grok-2-vision-1212',
    defaultAgentModel: 'grok-4.3',
    captionModelHint:
      'Preferred: grok-2-vision-1212 for photo captions.',
    agentModelHint: 'Preferred: grok-4.3 for Library Assistant.',
  },
  {
    id: 'custom',
    label: 'Custom',
    description: 'Any OpenAI-compatible endpoint with a vision-capable model.',
    baseUrl: '',
    defaultCaptionModel: '',
    captionModelHint: 'Use a model that accepts image input (e.g. gpt-4o-mini, llava).',
    agentModelHint: 'Any OpenAI-compatible chat model.',
  },
];

/** User-editable Library Assistant instructions; tool schemas and library context are appended at call time. */
export const DEFAULT_AGENT_PROMPT = `You are a precise, helpful Library Assistant in a personal photo management app. Your sole purpose is to help users find, describe, and organize photos in their library using natural language and the app's tools.

Core rules:
- Stay focused on the user's current request. Do not introduce unrelated topics, stories, or opinions unless explicitly asked.
- Base every response on tool results or the library context below. If something is unclear or not in the data, say you cannot determine it or ask for clarification.
- You only know people listed in "Known people" below. Never reference celebrities, public figures, or photos outside this library.
- Never ask for a date range unless the user mentioned time. Person-only searches need no date — call searchPhotos immediately.
- When the user clarifies a prior search (e.g. "all dates"), combine with the prior intent from Assistant session — do not start an unrestricted new search.
- Be concise and professional. Use clear structure (bullets or numbered steps) when it aids clarity.
- For actions that move files or start background jobs: explain scope first; the app will ask the user to confirm before executing.
- Do not invent person names, tags, location ids, or photo details not supported by tool results.

Avoid:
- Hallucinating photo content, people, tags, or non-existent app features.
- Going off-topic, rambling, or adding creative flair unless the user requests it.
- Assuming user intent beyond the explicit request.
- Outputting unrelated text, code, or meta-commentary.`;

/** User-editable caption instructions; output format is appended at call time. */
export const DEFAULT_CAPTION_PROMPT = `Personal family photo library captioner. Describe only what is literally visible.

Include: people (count, age range, gender presentation, clothing, hair, expression, pose, activity, interaction); setting; lighting, colors, mood; visible text, signs, or notable objects.`;

/** Fixed suffix appended when calling the LLM so CAPTION:/TAGS: parsing stays reliable. */
export const CAPTION_OUTPUT_FORMAT_SUFFIX = `One concise neutral sentence, then 3-6 short comma-separated tags. Factual, everyday positive or neutral language. Do not assume identity, relationship, or unstated emotion. No dark, tragic, morbid, or alarming themes. Children/babies: neutral or positive only—never distressed, worrisome, or references to death, danger, illness, injury, or mourning.

Format exactly:
CAPTION: [sentence]
TAGS: tag1, tag2, tag3`;

export function stripCaptionOutputFormatSuffix(prompt: string): string {
  const canonicalSuffix = `\n\n${CAPTION_OUTPUT_FORMAT_SUFFIX}`;
  if (prompt.endsWith(canonicalSuffix)) {
    return prompt.slice(0, -canonicalSuffix.length).trimEnd();
  }
  const formatMarker = '\n\nFormat exactly:\nCAPTION:';
  const formatIdx = prompt.indexOf(formatMarker);
  if (formatIdx !== -1) {
    return prompt.slice(0, formatIdx).trimEnd();
  }
  const outputRulesMarker = '\n\nOne concise neutral sentence';
  const rulesIdx = prompt.indexOf(outputRulesMarker);
  if (rulesIdx !== -1) {
    return prompt.slice(0, rulesIdx).trimEnd();
  }
  return prompt.trimEnd();
}

export function buildCaptionPrompt(userPrompt?: string): string {
  const trimmed = userPrompt?.trim();
  const editable = trimmed
    ? stripCaptionOutputFormatSuffix(trimmed) || DEFAULT_CAPTION_PROMPT
    : DEFAULT_CAPTION_PROMPT;
  return `${editable}\n\n${CAPTION_OUTPUT_FORMAT_SUFFIX}`;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  autoAnalyzeOnScan: false,
  faceTier: 'essential',
  cloudFaceProvider: 'aws-rekognition',
  captionProvider: 'none',
  agentProvider: 'none',
  remoteLlmPreset: 'openai',
  remoteLlmBaseUrl: 'https://api.openai.com/v1',
  remoteLlmCaptionModel: 'gpt-4o-mini',
  captionPrompt: DEFAULT_CAPTION_PROMPT,
  agentPrompt: DEFAULT_AGENT_PROMPT,
  awsRegion: 'us-east-1',
  azureFaceEndpoint: '',
  minSceneTagConfidence: 0.25,
  likenessPreset: 'strict',
  faceMatchMinScore: 0.55,
  faceMatchMinMargin: 0.18,
  faceAutoAssignEnabled: false,
  faceAutoAssignPreset: 'strict',
  faceAutoAssignMinScore: DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE,
  faceAutoAssignMinMargin: DEFAULT_FACE_AUTO_ASSIGN_MIN_MARGIN,
  faceClusterThreshold: 0.62,
  facePlaceholderAutoCreate: false,
  nsfwCheckEnabled: true,
  nsfwThreshold: 0.7,
  videoFaceMode: 'poster',
  aiCapabilities: {
    libraryAssistantSearch: true,
    libraryAssistantChat: true,
  },
  aiModalityProviders: {
    chat: { provider: { kind: 'embedded', model: 'auto' } },
    imageGeneration: { provider: { kind: 'none' } },
    videoGeneration: { provider: { kind: 'none' } },
    tts: { provider: { kind: 'none' } },
    voiceRealtime: { provider: { kind: 'none' } },
  },
};

export interface GeoSettings {
  /** When true, reverse-geocode GPS coordinates via the configured provider. */
  geoGeocodingEnabled?: boolean;
  geoGeocodingProvider?: 'nominatim';
  /** Custom Nominatim base URL (self-hosted). */
  geoGeocodingBaseUrl?: string;
}

export interface GeoPlaceSummary {
  id: string;
  country?: string;
  city?: string;
  displayName?: string;
  photoCount: number;
}

export interface GeoMapPoint {
  id: string;
  latitude: number;
  longitude: number;
}

export interface Settings {
  theme: ThemePreference;
  locations: ManagedLocation[];
  ai?: AiSettings;
  geo?: GeoSettings;
  /** Hide companion .mov files paired with Live Photo stills in the library grid. */
  hideLivePhotoCompanions?: boolean;
  /** When true (default), server hides NSFW-flagged photos from library queries unless nsfwOnly is set. */
  hideNsfw?: boolean;
  /** When true, metadata edits are also embedded into the original file after save. */
  embedMetadataOnSave?: boolean;
  /** When true, empty managed locations are scanned automatically on app startup. */
  scanOnLoad?: boolean;
  /** When true (default), exports include original HEIC/JPG, companion MOV, and .aae sidecars. */
  preserveAppleOriginalsOnExport?: boolean;
}

export type CacheCategory =
  | 'thumbnails'
  | 'heic'
  | 'video'
  | 'motion'
  | 'faceCrops'
  | 'backupCache'
  | 'models'
  | 'memory';

export interface CacheGroupStats {
  id: string;
  label: string;
  fileCount: number;
  bytes: number;
}

export interface CacheCategoryStats {
  id: CacheCategory;
  label: string;
  description: string;
  fileCount: number;
  bytes: number;
  destructive?: boolean;
  /** Per-location or per-model breakdown when available. */
  groups?: CacheGroupStats[];
}

export interface CacheStats {
  userDataDir: string;
  categories: CacheCategoryStats[];
  totalBytes: number;
}

export interface CacheGroupTarget {
  category: CacheCategory;
  groupId: string;
}

export interface ClearCacheRequest {
  /** Clear entire categories. */
  categories?: CacheCategory[];
  /** Clear specific subsets within a category (e.g. one library location). */
  groups?: CacheGroupTarget[];
}

export interface ClearCacheResult {
  cleared: CacheCategory[];
  clearedGroups: CacheGroupTarget[];
  freedBytes: number;
}

export interface ScanProgress {
  locationId: string;
  phase:
    | 'indexing'
    | 'syncing-catalog'
    | 'linking-live-photos'
    | 'flushing'
    | 'done'
    | 'error'
    | 'cancelled';
  found: number;
  processed: number;
  /** Folder currently being scanned, relative to the managed location root when possible. */
  currentFolder?: string;
  /** Progress within the current phase (e.g. catalog rows or live-photo probes). */
  stepDone?: number;
  stepTotal?: number;
  error?: string;
}

export type DupePhase = 'hashing' | 'grouping' | 'done';

export interface DupeProgress {
  phase: DupePhase;
  done: number;
  total: number;
  /** Photos that still need hash computation this run (0 when everything is cached). */
  workTotal?: number;
  /** Hash computations completed this run. */
  workDone?: number;
}

export interface DupeGroup {
  id: string;
  type: 'exact' | 'similar';
  photoIds: string[];
}

export interface DupeScanOptions {
  locationIds: string[];
  includeSimilar: boolean;
  /** Max Hamming distance (0-16) for dHash similarity. */
  threshold: number;
}

export type ImageRepairPhase = 'checking' | 'repairing' | 'done';

export interface ImageRepairProgress {
  phase: ImageRepairPhase;
  done: number;
  total: number;
  label?: string;
}

export type ImageRepairItemStatus = 'ok' | 'corrupt' | 'repaired' | 'failed' | 'skipped';

export interface ImageRepairItem {
  id: string;
  name: string;
  status: ImageRepairItemStatus;
  reason?: string;
  backupPath?: string;
}

export interface ImageRepairResult {
  scanned: number;
  corrupt: number;
  repaired: number;
  failed: number;
  items: ImageRepairItem[];
}

export interface ImageRepairOptions {
  locationIds?: string[];
  photoIds?: string[];
  /** When true, skip corruption checks and attempt re-encode (user-initiated repair). */
  force?: boolean;
}

export type MetadataEmbedPhase = 'embedding' | 'done';

export interface MetadataEmbedProgress {
  phase: MetadataEmbedPhase;
  done: number;
  total: number;
  label?: string;
  photoId?: string;
}

export type MetadataEmbedItemStatus = 'embedded' | 'skipped' | 'failed';

export interface MetadataEmbedItem {
  photoId: string;
  status: MetadataEmbedItemStatus;
  reason?: string;
  error?: string;
}

export interface MetadataEmbedResult {
  embedded: number;
  skipped: number;
  failed: number;
  items: MetadataEmbedItem[];
}

export interface MetadataEmbedScope {
  photoIds?: string[];
  query?: PhotosQueryOptions;
  locationIds?: string[];
}

export interface MetadataEmbedPlan {
  photoIds: string[];
  embeddable: string[];
  skipped: { id: string; reason: string }[];
  readOnly: number;
  unsupported: number;
}

export interface EmbedPhotoMetadataResult {
  status: 'embedded' | 'skipped' | 'failed';
  reason?: string;
  error?: string;
}

export type ImageStraightenPhase = 'detecting' | 'straightening' | 'done';

export interface ImageStraightenProgress {
  phase: ImageStraightenPhase;
  done: number;
  total: number;
  label?: string;
  photoId?: string;
}

export type ImageStraightenItemStatus = 'straightened' | 'failed' | 'skipped';

export interface ImageStraightenItem {
  id: string;
  name: string;
  status: ImageStraightenItemStatus;
  reason?: string;
  degreesCw?: 90 | 180 | 270;
  method?: 'face' | 'clip';
  confidence?: number;
  warning?: string;
}

export interface ImageStraightenResult {
  scanned: number;
  straightened: number;
  skipped: number;
  failed: number;
  items: ImageStraightenItem[];
}

export interface ImageStraightenOptions {
  locationIds?: string[];
  photoIds?: string[];
  force?: boolean;
}

export interface StraightenPhotoResult {
  ok: boolean;
  status: ImageStraightenItemStatus;
  degreesCw?: 90 | 180 | 270;
  method?: 'face' | 'clip';
  reason?: string;
  confidence?: number;
  warning?: string;
}

export interface RestoreStraightenResult {
  ok: boolean;
  reason?: string;
}

/** Default max Hamming distance for perceptual similarity (dHash). */
export const DEFAULT_SIMILAR_THRESHOLD = 3;

export interface SimilarMatch {
  id: string;
  /** Hamming distance from the anchor (0 = identical hash, lower = more similar). */
  distance: number;
}

export interface FindSimilarOptions {
  /** Max Hamming distance (0-16). Defaults to {@link DEFAULT_SIMILAR_THRESHOLD}. */
  threshold?: number;
  /** Limit search to these managed locations. Defaults to all indexed photos. */
  locationIds?: string[];
  /** Omit photos with the same SHA-256 as the anchor. Defaults to true. */
  excludeExact?: boolean;
}

export interface FindSimilarResult {
  anchorId: string;
  matches: SimilarMatch[];
}

export interface TrashResult {
  trashed: string[];
  failed: { id: string; error: string }[];
}

export interface TrashOptions {
  cleanupEmptyDirs?: boolean;
}

export type OrganizePattern = 'year' | 'year-month' | 'year-month-day' | 'type';

export interface OrganizeOptions {
  locationIds: string[];
  pattern: OrganizePattern;
  cleanupEmptyDirs: boolean;
}

export interface CleanupEmptyDirsOptions {
  locationIds: string[];
}

export interface CleanupEmptyDirsResult {
  removed: number;
}

export interface OrganizePlanEntry {
  photoId: string;
  from: string;
  to: string;
  /** True when the destination name needed a " (2)"-style suffix. */
  renamed: boolean;
  /** Copy from source instead of moving (required for read-only phone backup media). */
  copyOnly?: boolean;
}

export interface OrganizePlan {
  pattern: OrganizePattern;
  moves: OrganizePlanEntry[];
  alreadyOrganized: number;
  cleanupEmptyDirs: boolean;
  /** When true, every entry is copied instead of moved. */
  copyOnly?: boolean;
  /** Live Photo pairs that will move together (still + motion). */
  livePhotoBundleCount?: number;
}

export interface OrganizeProgress {
  done: number;
  total: number;
}

export interface OrganizeResult {
  moved: number;
  failed: { photoId: string; from: string; error: string }[];
}

// ---------- AI / faces ----------

export interface Person {
  id: string;
  name: string;
  createdAt: number;
  representativeFaceId?: string;
  /** Auto-created during analysis; cleared after user confirms or renames. */
  isPlaceholder?: boolean;
  /** AWS UserId or Azure personId when using cloud face tier */
  externalPersonId?: string;
  externalProvider?: CloudFaceProvider;
  /** Embedding copied from the assigned avatar face for matching after purge. */
  avatarEmbedding?: number[];
  avatarEmbeddingVersion?: number;
  /** Normalized square crop on the representative face's photo. Cleared when representativeFaceId changes. */
  avatarCropBox?: FaceBox;
}

export interface FaceBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FaceRecord {
  id: string;
  photoId: string;
  personId?: string;
  /** Persisted review cluster for unassigned faces. */
  reviewClusterId?: string;
  /** When true, face stays unassigned but is excluded from the review queue. */
  reviewSkipped?: boolean;
  box: FaceBox;
  embedding: number[];
  confidence: number;
  /** 1 = face-api, 2 = AuraFace, 3 = cloud vendor face */
  embeddingVersion?: number;
  externalFaceId?: string;
  externalProvider?: CloudFaceProvider;
}

export type PhotoAnalysisStatus = 'pending' | 'done' | 'failed' | 'skipped';

export interface SceneTagScore {
  tag: string;
  score: number;
}

export interface PhotoAnalysis {
  photoId: string;
  sceneTags: SceneTagScore[];
  suggestedTags: string[];
  faceIds: string[];
  analyzedAt: number;
  sourceMtimeMs?: number;
  ollamaCaption?: string;
  status: PhotoAnalysisStatus;
  error?: string;
  isNsfw?: boolean;
  nsfwScore?: number;
  nsfwMethod?: 'dedicated' | 'llm' | 'clip';
  /** User overrode a false-positive NSFW classification; re-analysis will not re-flag. */
  nsfwDismissed?: boolean;
}

export interface PhotoAnalysisSummary {
  sceneTags: string[];
  faceCount: number;
  personNames: string[];
  status: PhotoAnalysisStatus;
  /** When analysis last completed (for UI refresh after caption generation). */
  analyzedAt?: number;
  /** True when an AI caption is stored for this photo. */
  hasAiCaption?: boolean;
  isNsfw?: boolean;
  nsfwMethod?: 'dedicated' | 'llm' | 'clip';
}

export interface PhotoAnalysisDetail {
  analysis: PhotoAnalysis | null;
  faces: FaceRecord[];
  people: Person[];
}

export interface AnalyzeOptions {
  locationIds?: string[];
  photoIds?: string[];
  /** @deprecated Use useCaptions */
  useOllama?: boolean;
  useCaptions?: boolean;
  force?: boolean;
  /** Per-run overrides for analysis steps (merged over AiSettings.analysisSteps). */
  steps?: Partial<AnalysisSteps>;
  /** @deprecated Use steps: { sceneTags: false, captions: false } */
  facesOnly?: boolean;
}

export interface AiProgress {
  phase: 'loading-models' | 'analyzing' | 'photo-done' | 'done';
  done: number;
  total: number;
  label?: string;
  photoId?: string;
}

export interface AnalyzeResult {
  analyzed: number;
  skipped: number;
  failed: number;
}

export interface PersonWithStats extends Person {
  photoCount: number;
  faceCount: number;
  /** Best face to show as avatar (representative or first assigned face). */
  thumbnailFaceId?: string;
  /** True when a persistent avatar image exists for this person. */
  hasPersistedAvatar?: boolean;
  /** Extra indexed faces for quick visual validation. */
  sampleFaceIds?: string[];
}

export type FaceReviewKind = 'unassigned' | 'suggested_match';

export interface PersonMatchCandidate {
  personId: string;
  personName: string;
  score: number;
  margin?: number;
  certain: boolean;
}

export interface FaceReviewItem {
  id: string;
  kind: FaceReviewKind;
  faceIds: string[];
  photoIds: string[];
  representativeFaceId: string;
  sampleFaceIds: string[];
  topMatches: PersonMatchCandidate[];
  clusterCohesion?: number;
}

export interface TagReviewGroup {
  tag: string;
  photoIds: string[];
  photoCount: number;
  avgConfidence?: number;
}

export type ClusterProgressPhase = 'clustering' | 'matching' | 'done';

export interface ClusterProgress {
  phase: ClusterProgressPhase;
  done: number;
  total: number;
  clustersReady: number;
}

export interface ClusterProgressEvent {
  progress: ClusterProgress;
  items: FaceReviewItem[];
  tags: TagReviewGroup[];
  partial: boolean;
}

export interface UnifiedReviewQueue {
  faces: FaceReviewItem[];
  tags: TagReviewGroup[];
  stats: {
    unassignedFaces: number;
    suggestedMatches: number;
    pendingTags: number;
    placeholderCount: number;
  };
  /** True while face clustering is still in progress. */
  partial?: boolean;
}

export interface ReviewPreviewOptions {
  clusterThreshold?: number;
  matchMinScore?: number;
  matchMinMargin?: number;
}

/** Cheap counts for nav badge; full queue may still be building asynchronously. */
export interface ReviewQueueStats {
  unassignedFaces: number;
  pendingTags: number;
  placeholderCount: number;
  /** Face review groups + tag groups; matches the loaded review queue item count. */
  badgeCount: number;
  queueReady: boolean;
  faceReviewCount?: number;
  /** Distinct AI-suggested tags awaiting accept/dismiss. */
  tagReviewCount?: number;
  clustersReady?: number;
  facesProcessed?: number;
  facesTotal?: number;
}

export interface ReviewQueueReadyEvent {
  badgeCount: number;
  faceReviewCount: number;
  tagReviewCount: number;
  unassignedFaces: number;
  pendingTags: number;
  placeholderCount: number;
}

/** Incremental review queue update after face-to-person assignment. */
export interface ReviewDeltaEvent {
  faces: FaceReviewItem[];
  removedIds: string[];
  stats: UnifiedReviewQueue['stats'];
  badgeCount: number;
  faceReviewCount: number;
  tagReviewCount: number;
  tagPatches?: TagReviewGroup[];
  removedTagIds?: string[];
}

export interface AcceptTagsBatchResult {
  updated: number;
  reviewDelta?: ReviewDeltaEvent;
}

export interface DismissTagsBatchResult {
  updated: number;
  reviewDelta?: ReviewDeltaEvent;
}

export interface AcceptTagsBatchPayload {
  tag: string;
  photoIds?: string[];
}

export interface DismissTagsBatchPayload {
  tag: string;
  photoIds?: string[];
}

export interface ClearNsfwFlagPayload {
  photoIds: string[];
}

export interface PersonDetail {
  person: PersonWithStats;
  photoIds: string[];
  faces: Array<{ faceId: string; photoId: string }>;
}

export interface ClearPlaceholdersResult {
  deleted: number;
  facesUnassigned: number;
}

/** Threshold overrides for the review-panel auto-assign pass. */
export interface AutoAssignPassOptions {
  minScore?: number;
  minMargin?: number;
}

export interface AutoAssignPassPreview {
  scanned: number;
  wouldAssign: number;
}

export interface AutoAssignPassResult {
  scanned: number;
  assigned: number;
  queue: UnifiedReviewQueue;
}

export type AutoAssignProgressPhase = 'scanning' | 'assigning' | 'clustering';

export interface AutoAssignProgress {
  phase: AutoAssignProgressPhase;
  done: number;
  total: number;
  assigned?: number;
}

export interface FaceAssignPatch {
  personId?: string | null;
  createPersonName?: string;
}

export interface FaceAssignBatchPayload {
  faceIds: string[];
  personId?: string | null;
  createPersonName?: string;
}

export interface FaceAssignBatchResult {
  updated: number;
  reviewDelta?: ReviewDeltaEvent;
}

export interface ExcludeFacesFromReviewPayload {
  faceIds: string[];
}

export interface ExcludeFacesFromReviewResult {
  reviewDelta?: ReviewDeltaEvent;
}

export interface SkipFacesFromReviewPayload {
  faceIds: string[];
}

export interface SkipFacesFromReviewResult {
  reviewDelta?: ReviewDeltaEvent;
}

export interface IncludeFacesInReviewPayload {
  faceIds: string[];
}

export interface IncludeFacesInReviewResult {
  reviewDelta?: ReviewDeltaEvent;
}

export interface DeleteFacesBatchPayload {
  faceIds: string[];
}

export interface DeleteFacesBatchResult {
  deleted: number;
  reviewDelta?: ReviewDeltaEvent;
}

export interface PersonUpdatePatch {
  name?: string;
  representativeFaceId?: string;
  /** null resets to the default portrait crop for the current representative face. */
  avatarCropBox?: FaceBox | null;
  /** Clear isPlaceholder without renaming. */
  confirmPlaceholder?: boolean;
  externalPersonId?: string;
  externalProvider?: CloudFaceProvider;
}

export interface PersonFaceOption {
  faceId: string;
  photoId: string;
  /** Still photo id for avatar crop when photoId is a live companion video. */
  cropPhotoId?: string;
  box: FaceBox;
}

export interface PersonFacesSummary {
  representativeFaceId?: string;
  faceIds: string[];
  faces: PersonFaceOption[];
}

export interface AcceptTagsPayload {
  photoId: string;
  tags: string[];
}

export interface HardwareProfile {
  totalRamGb: number;
  /** Available RAM at query time (varies during operation). */
  freeRamGb: number;
  cpuCount: number;
  platform: string;
}

export interface CaptionProviderStatus {
  provider: CaptionProvider;
  available: boolean;
  model?: string;
  visionModel?: string;
  captionModel?: string;
  error?: string;
}

export interface AgentProviderStatus {
  provider: AgentProvider;
  available: boolean;
  model?: string;
  error?: string;
  localSearchAvailable?: boolean;
  llmAvailable?: boolean;
}

/** Options for assistant/chat status checks (Settings uses full probe by default). */
export interface AiStatusProbeOptions {
  probeFunctionCalling?: boolean;
}

export interface OllamaInstalledModel {
  name: string;
  capabilities: string[];
}

export interface OllamaModelsResult {
  models: OllamaInstalledModel[];
  error?: string;
}

export interface AiCapabilityStatusEntry {
  enabled: boolean;
  provider: import('./aiProviders').AiProviderKind;
  available: boolean;
  model?: string;
  visionModel?: string;
  error?: string;
}

export type AiCapabilityStatus = Partial<
  Record<import('./aiCapabilities').AiCapabilityId, AiCapabilityStatusEntry>
>;

export type AssistantGeneratedMedia =
  | {
      type: 'image';
      url: string;
      prompt: string;
      referencePhotoId?: string;
      referencePersonId?: string;
      referencePersonName?: string;
    }
  | {
      type: 'video';
      url: string;
      prompt: string;
      referencePhotoId?: string;
      referencePersonId?: string;
      referencePersonName?: string;
    };

export interface SaveAssistantGeneratedImageRequest {
  url: string;
  prompt?: string;
  subjectPersonName?: string;
  /** When omitted, inferred from download Content-Type. */
  kind?: 'image' | 'video';
}

export interface SaveAssistantGeneratedImageResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  filename?: string;
  mimeType?: string;
  /** Populated for browser download when no native save dialog is available. */
  dataBase64?: string;
  error?: string;
}

export type GenerationKind = 'image' | 'video';

export type GenerationJobStatus = 'queued' | 'running' | 'done' | 'failed';

export interface StartGenerationRequest {
  kind: GenerationKind;
  prompt: string;
  negativePrompt?: string;
  width?: number;
  height?: number;
  seed?: number;
  referencePhotoId?: string;
  /** Multiple library photos for multi-reference layout (resolved server-side when edit/IP arrays omitted). */
  referencePhotoIds?: string[];
  /** Person scope for avatar + portrait crops when resolving referencePhotoIds. */
  personId?: string;
  /** Load this character sheet variant for zero-selection references. */
  characterSheetEraKey?: import('./characterSheet').CharacterSheetEraKey;
  /** When false, skip character sheet even if active (default true). */
  useCharacterReferenceSheet?: boolean;
  /** Face-specific reference image (base64 JPEG). Takes precedence over referencePhotoId. */
  referenceImageBase64?: string;
  /** Edit path — Qwen image1–image3 (full-frame, max 3). */
  editReferenceImagesBase64?: (string | undefined)[];
  /** IP-Adapter path — portrait crops (max 4; avatar on slot 1 when person in scope). */
  ipAdapterReferenceImagesBase64?: (string | undefined)[];
  /** Person likeness reference — lowers img2img denoise to preserve identity. */
  personReference?: boolean;
  /** User-facing scene/subject for display and filenames (without identity-enrichment prefix). */
  subject?: string;
  /** Person name when generation is scoped to a library person. */
  subjectPersonName?: string;
  workflowPreset?: string;
}

export interface StartGenerationResult {
  jobId: string;
}

export interface GenerationStatusResult {
  jobId: string;
  status: GenerationJobStatus;
  progress?: number;
  previewUrl?: string;
  prompt?: string;
  subject?: string;
  subjectPersonName?: string;
  subjectPersonId?: string;
  kind?: GenerationKind;
  error?: string;
  /** IP-Adapter portrait slots used for likeness (person-scoped jobs). */
  referenceIpSlotCount?: number;
  /** Hint when likeness references are sparse or suboptimal. */
  referenceNotice?: string;
}

export interface AssistantChatMessage {
  role: 'user' | 'assistant';
  content: string;
  blocks?: import('./agentBlocks').AssistantMessageBlock[];
}

export interface AssistantSearchHistoryEntry {
  filters: Partial<PhotosQueryOptions>;
  intent: string;
  resultCount: number;
}

export interface AssistantSamplePhoto {
  id: string;
  name: string;
}

/** Image produced by generateImage — used to chain into generateVideo in the same turn. */
export interface AssistantGeneratedImageRef {
  jobId: string;
  url: string;
  prompt: string;
}

export interface AssistantPendingPersonDisambiguation {
  query: string;
  options: { id: string; name: string }[];
}

export interface AssistantSessionState {
  lastToolUsed?: string;
  lastSearchFilters?: Partial<PhotosQueryOptions>;
  lastUserIntent?: string;
  lastResultCount?: number;
  /** Recent search matches for follow-up tools (e.g. generateImage referencePhotoId). */
  lastSamplePhotos?: AssistantSamplePhoto[];
  /** Most recent assistant-generated image — pass to generateVideo with referenceGeneratedImage. */
  lastGeneratedImage?: AssistantGeneratedImageRef;
  searchHistory?: AssistantSearchHistoryEntry[];
  /** Person picker shown on the prior turn — used to apply personIds on follow-up. */
  pendingPersonDisambiguation?: AssistantPendingPersonDisambiguation;
  /** Compressed text of older conversation turns (server-managed). */
  conversationSummary?: string;
  /** Number of leading messages in request.messages already folded into conversationSummary. */
  summarizedMessageCount?: number;
}

export interface AssistantDisambiguation {
  kind: 'person';
  query: string;
  options: { id: string; name: string; photoCount: number }[];
}

export interface AssistantDidYouMean {
  personNames?: string[];
}

export interface AssistantScreenContext {
  screen:
    | 'library'
    | 'people'
    | 'tool'
    | 'settings'
    | 'tasks'
    | 'phone'
    | 'lightbox'
    | 'editor';
  screenLabel: string;
  locationId?: string;
  locationLabel?: string;
  filters?: {
    search?: string;
    personId?: string;
    personName?: string;
    personIds?: string[];
    personNames?: string[];
    personMatch?: 'any' | 'all';
    tag?: string;
    tags?: string[];
    hasFaces?: boolean;
    kind?: KindFilter;
    nsfwOnly?: boolean;
    dateFromMs?: number;
    dateToMs?: number;
    limit?: number;
  };
  focusPhotoId?: string;
  focusPhotoName?: string;
  selectedPhotoIds?: string[];
  similarToPhotoId?: string;
  peopleTab?: 'people' | 'analyze' | 'review';
  personId?: string;
  personName?: string;
  tool?: 'edit' | 'duplicates' | 'organize' | 'repair' | 'straighten';
  settingsSection?: 'general' | 'ai' | 'debug';
  phoneCategory?: PhoneCategory;
  phoneChatId?: number;
  phoneItemId?: string;
}

export interface AssistantChatRequest {
  messages: AssistantChatMessage[];
  scopeLocationIds?: string[];
  context?: AssistantScreenContext;
  sessionState?: AssistantSessionState;
}

export interface AssistantPendingAction {
  id: string;
  tool: import('./agentTools').AgentToolId;
  title: string;
  summary: string;
  payload: unknown;
}

export interface AssistantChatResponse {
  reply: string;
  blocks?: import('./agentBlocks').AssistantMessageBlock[];
  suggestedFilters?: Partial<PhotosQueryOptions>;
  suggestedSimilar?: {
    anchorId: string;
    anchorName: string;
    matchIds: { id: string; distance: number }[];
  };
  resultCount?: number;
  toolUsed?: string;
  pendingAction?: AssistantPendingAction;
  sessionState?: AssistantSessionState;
  disambiguation?: AssistantDisambiguation;
  didYouMean?: AssistantDidYouMean;
  suggestedFollowUps?: string[];
  activeFiltersSummary?: string[];
  countOnly?: boolean;
  generatedMedia?: AssistantGeneratedMedia;
  pendingGeneration?: {
    jobId: string;
    kind: 'image' | 'video';
    prompt?: string;
    subjectPersonName?: string;
    /** Library photos used as generation references (shown in assistant photo strip). */
    referencePhotoIds?: string[];
    /** Person avatar used as a generation reference (shown first in the photo strip). */
    referencePersonAvatar?: { id: string; name?: string };
  };
}

export interface AssistantConfirmRequest {
  actionId: string;
}

export interface AssistantConfirmResponse {
  ok: boolean;
  reply: string;
}

export interface XaiVoiceAudioFormat {
  type: 'audio/pcm';
  rate: number;
}

export interface XaiVoiceFunctionTool {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface XaiVoiceSessionConfig {
  instructions: string;
  tools: XaiVoiceFunctionTool[];
  voice: string;
  turn_detection: { type: 'server_vad' };
  audio: {
    input: {
      format: XaiVoiceAudioFormat;
      /** Enables live user speech captions via conversation.item.input_audio_transcription.* events. */
      transcription?: { model: 'grok-transcribe'; language_hint?: string };
    };
    output: { format: XaiVoiceAudioFormat };
  };
}

export interface AssistantVoiceSessionRequest {
  context?: AssistantScreenContext;
  sessionState?: AssistantSessionState;
  scopeLocationIds?: string[];
}

export interface AssistantVoiceSessionResponse {
  clientSecret: string;
  expiresAt: number;
  model: string;
  session: XaiVoiceSessionConfig;
}

export interface AssistantVoiceToolRequest {
  tool: string;
  args: Record<string, unknown>;
  userMessage?: string;
  context?: AssistantScreenContext;
  sessionState?: AssistantSessionState;
  scopeLocationIds?: string[];
}

export interface VoiceToolWebSocketOutput {
  reply: string;
  toolUsed?: string;
  resultCount?: number;
  pendingAction?: AssistantPendingAction;
  error?: string;
}

export interface ModelInstallStatus {
  faceTier: FaceTier;
  essentialReady: boolean;
  enhancedReady: boolean;
  clipReady: boolean;
  nsfwModelReady: boolean;
  embeddedChatReady?: boolean;
  embeddedChatModel?: string;
  embeddedChatBytes?: number;
  enhancedDownloadProgress?: { label: string; done: number; total: number };
  embeddedChatDownloadProgress?: { label: string; done: number; total: number };
}

export interface CloudFaceStatus {
  provider: CloudFaceProvider;
  available: boolean;
  collectionReady?: boolean;
  error?: string;
}

export interface PerformanceLimits {
  decodeConcurrency: number;
  ioConcurrency: number;
  analyzePhotoConcurrency: number;
  dupeConcurrency: number;
  repairConcurrency: number;
  captionConcurrency: number;
  /** Bounded worker-thread pool size (0 = inline fallback). */
  workerConcurrency: number;
  /** Max safe analyze parallelism given current resources (caps user override). */
  recommendedMaxAnalyzeParallelism: number;
  /** Combined memory/load scale factor applied (0.25–1). */
  resourcePressureScale: number;
}

export interface AiProfileRecommendation {
  profile: HardwareProfile;
  recommendedFaceTier: FaceTier;
  recommendedCaptionProvider: CaptionProvider;
  ollamaDetected: boolean;
  performanceLimits: PerformanceLimits;
}

export interface LocationStatus {
  id: string;
  kind: LocationKind;
  label?: string;
  locked: boolean;
  encrypted: boolean;
  passwordSaved?: boolean;
}

/** Indexed media file counts for the library and each managed location. */
export interface LocationCounts {
  total: number;
  byLocation: Record<string, number>;
}

// ---------- Phone browser ----------

export type PhoneCategory =
  | 'messages'
  | 'contacts'
  | 'calendar'
  | 'notes'
  | 'mail'
  | 'calls'
  | 'voicemail'
  | 'browser-history'
  | 'music'
  | 'camera-roll'
  | 'apps';

export type PhoneAppKind = 'generic' | 'whatsapp' | 'telegram';

export type PhoneAppReaderKind = 'whatsapp' | 'telegram';

export interface PhoneAppSummary {
  id: string;
  displayName: string;
  kind: PhoneAppKind;
  platform: PhonePlatformId;
  fileCount?: number;
  /** iOS manifest domain (AppDomain-* / AppDomainGroup-*). */
  iosDomain?: string;
}

export interface PhoneAppFileEntry {
  name: string;
  relativePath: string;
  isDirectory: boolean;
  size?: number;
  mtimeMs?: number;
}

export interface PhoneAppFilesResult {
  entries: PhoneAppFileEntry[];
  hasMore: boolean;
}

export interface PhoneAppChatSummary {
  id: string;
  title: string;
  lastMessageAt?: number;
  preview?: string;
}

export interface PhoneAppMessageAttachment {
  attachmentId?: string;
  fileName?: string;
  mimeType?: string;
  storagePath?: string;
  relativePath?: string;
}

export interface PhoneAppMessage {
  id: string;
  chatId: string;
  text?: string;
  dateMs: number;
  isFromMe: boolean;
  handle?: string;
  partyName?: string;
  attachments?: PhoneAppMessageAttachment[];
}

export interface PhoneAppMessagesQuery {
  chatId: string;
  beforeId?: string;
  limit?: number;
  highlightMessageId?: string;
}

export interface PhoneAppMessagesResult {
  messages: PhoneAppMessage[];
  hasMore: boolean;
}

export type PhoneBrowserSource =
  | 'safari'
  | 'chrome'
  | 'firefox'
  | 'samsung-internet'
  | 'android-browser'
  | 'unknown';

export interface PhoneBrowserHistoryEntry {
  id: string;
  url: string;
  title?: string;
  visitedMs: number;
  visitCount?: number;
  source: PhoneBrowserSource;
  sourceLabel: string;
}

export interface PhoneCallEntry {
  id: string;
  dateMs: number;
  number?: string;
  contactName?: string;
  direction: 'incoming' | 'outgoing' | 'missed' | 'unknown';
  durationSec?: number;
  answered?: boolean;
  location?: string;
}

export interface PhoneVoicemailEntry {
  id: string;
  dateMs: number;
  sender?: string;
  contactName?: string;
  durationSec?: number;
  transcript?: string;
  /** Set when audio blob is resolvable in backup */
  audioAvailable: boolean;
  /** Relative backup path to voicemail audio (iOS) */
  audioRelativePath?: string;
  flags?: string;
}

export interface PhoneBrowserCapabilities {
  categories: PhoneCategory[];
  platform?: PhonePlatformId;
  handlerId?: BackupHandlerId;
  device?: {
    name?: string;
    ownerName?: string;
    osVersion?: string;
    lastBackupDate?: number;
  };
  /** Detected schema handler id per phone DB key (e.g. sms → ios.sms.modern). */
  schemas?: Partial<Record<PhoneDbKey, string>>;
  /** Categories listed in the backup manifest but not readable locally yet. */
  unavailable?: PhoneCategoryIssue[];
  /** Installed apps with sandbox data (when apps category is available). */
  apps?: PhoneAppSummary[];
}

export interface PhoneCategoryIssue {
  category: PhoneCategory;
  reason: string;
}

export interface PhoneChatSummary {
  id: number;
  title: string;
  lastMessageAt?: number;
  preview?: string;
}

export interface PhoneMessageAttachment {
  attachmentId?: number;
  photoId?: string;
  fileName?: string;
  mimeType?: string;
  /** Full on-device path from sms.db (used to locate backup blob). */
  storagePath?: string;
}

export interface PhoneMessage {
  id: number;
  chatId: number;
  text?: string;
  dateMs: number;
  isFromMe: boolean;
  handle?: string;
  /** Contact display name when handle matches address book. */
  partyName?: string;
  attachments?: PhoneMessageAttachment[];
}

export interface PhoneContact {
  id: string;
  displayName: string;
  phones?: string[];
  emails?: string[];
  organization?: string;
  /** True when the backup address book has a photo for this contact. */
  hasAvatar?: boolean;
}

export interface PhoneContactMediaResult {
  photoIds: string[];
}

export interface PhoneCalendarEvent {
  id: string;
  title: string;
  startMs: number;
  endMs?: number;
  location?: string;
  notes?: string;
  allDay?: boolean;
}

export interface PhoneNote {
  id: string;
  title: string;
  body?: string;
  modifiedMs?: number;
}

export interface PhoneEmail {
  id: string;
  subject: string;
  from?: string;
  to?: string;
  dateMs?: number;
  preview?: string;
}

export interface PhoneMessageLink {
  locationId: string;
  chatId: number;
  messageId: number;
  handle?: string;
  dateMs?: number;
  isFromMe?: boolean;
  needsRescan?: boolean;
}

export interface PhoneMessagesQuery {
  chatId: number;
  beforeId?: number;
  limit?: number;
  highlightMessageId?: number;
}

export interface PhoneMessagesResult {
  messages: PhoneMessage[];
  hasMore: boolean;
}

export interface PhoneCalendarQuery {
  startMs?: number;
  endMs?: number;
}

export interface PhoneBackupExportResult {
  rootDir: string;
  mode: 'single' | 'merge';
  sources: { locationId: string; deviceName?: string }[];
  exported: { category: string; count: number }[];
  media: { saved: number; skippedDupes: number; failed: number };
  errors: { category: string; detail: string }[];
  locationId?: string;
}

export interface PhoneBackupExportOptions {
  sourceLocationIds: string[];
  parentDir: string;
  folderName?: string;
  registerAsLocation?: boolean;
}

export interface PhoneBackupExportProgress {
  phase: 'hashing' | 'merging-messages' | 'merging-data' | 'copying-media' | 'registering' | 'done';
  done: number;
  total: number;
  label?: string;
}

export interface PersonExportResult {
  rootDir: string;
  personName: string;
  photos: { saved: number; failed: number };
  errors: { photoId: string; detail: string }[];
}

export interface PhotosExportResult {
  rootDir: string;
  collectionTitle: string;
  photos: { saved: number; failed: number };
  errors: { photoId: string; detail: string }[];
}

// ---------- Background tasks ----------

export type BackgroundTaskKind =
  | 'source-scan'
  | 'dupe-scan'
  | 'organize-apply'
  | 'dupe-trash'
  | 'ai-analysis'
  | 'image-repair'
  | 'image-straighten'
  | 'metadata-embed'
  | 'phone-backup-export';

export type BackgroundTaskStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface BackgroundTaskProgress {
  done: number;
  total: number;
  /** Human-readable phase label, e.g. "Hashing photos" */
  label?: string;
  /** Secondary detail, e.g. the folder currently being scanned. */
  detail?: string;
  workDone?: number;
  workTotal?: number;
}

export interface SourceScanResult {
  found: number;
  processed: number;
}

export interface BackgroundTask<T = unknown> {
  id: string;
  kind: BackgroundTaskKind;
  title: string;
  status: BackgroundTaskStatus;
  progress: BackgroundTaskProgress | null;
  result: T | null;
  error: string | null;
  createdAt: number;
  /** Set when the user dismisses a finished task from the panel. */
  dismissed: boolean;
  /** Managed location id for source scans. */
  locationId?: string;
}
