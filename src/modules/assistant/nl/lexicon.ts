import type { AssistantScreenContext, AssistantSessionState } from '@shared/types';

// --- Session ---

export function isUndoIntent(message: string): boolean {
  return /\b(go back|previous search|undo|back to previous|last search)\b/i.test(message.trim());
}

export function isClearSessionIntent(message: string): boolean {
  return /\b(start over|new search|clear search|reset search)\b/i.test(message.trim());
}

// --- Search intent (fallback hint) ---

const SEARCH_KEYWORDS =
  /\b(photo|photos|picture|pictures|image|images|video|videos|audio|music|songs?|selfie|selfies|find|search|show|how many|count)\b/i;

export function isSearchIntent(message: string, people: { name: string }[]): boolean {
  const text = message.trim();
  if (!text) return false;
  if (SEARCH_KEYWORDS.test(text)) return true;
  const lower = text.toLowerCase();
  return people.some((p) => lower.includes(p.name.toLowerCase()));
}

// --- Unsupported UI tools ---

const GENERATIVE_EDIT_TAIL =
  /\b(to look like|as a|into a|into an|make it look|make this look|stylize|reimagine)\b/i;

export type UnsupportedUiToolId =
  | 'edit'
  | 'repair'
  | 'straighten'
  | 'embed-metadata'
  | 'phone-backup-export';

const UNSUPPORTED_UI: { id: UnsupportedUiToolId; label: string; pattern: RegExp }[] = [
  {
    id: 'edit',
    label: 'Image editor',
    pattern:
      /\b(open (?:the )?editor|image editor|edit (?:this|the|a) photo|crop (?:this|the|a)?|adjust exposure|edit photo)\b/i,
  },
  {
    id: 'repair',
    label: 'Repair photos',
    pattern: /\b(repair|corrupt|broken jpeg|fix (?:this|the|a)? ?(?:photo|image|jpeg|jpg)|fix corrupt)\b/i,
  },
  {
    id: 'straighten',
    label: 'Straighten photos',
    pattern: /\b(straighten|sideways|rotate upright|fix rotation|auto[- ]?rotate)\b/i,
  },
  {
    id: 'embed-metadata',
    label: 'Embed metadata',
    pattern: /\b(embed metadata|write tags to file|write metadata|embed tags)\b/i,
  },
  {
    id: 'phone-backup-export',
    label: 'Export phone backups',
    pattern: /\b(export phone backup|merge backup|phone backup export)\b/i,
  },
];

export function matchUnsupportedUiTool(message: string): UnsupportedUiToolId | null {
  if (GENERATIVE_EDIT_TAIL.test(message)) return null;
  for (const entry of UNSUPPORTED_UI) {
    if (entry.pattern.test(message)) return entry.id;
  }
  return null;
}

export function unsupportedUiToolLabel(id: UnsupportedUiToolId): string {
  return UNSUPPORTED_UI.find((e) => e.id === id)?.label ?? id;
}

// --- Library actions ---

const DUPLICATE_PERSON_SEARCH =
  /\b(?:duplicate|duplicates)\s+(?:photos?|pictures?|images?|videos?)\s+(?:of|with|featuring)\b/i;

export function isDuplicateScanIntent(message: string): boolean {
  if (DUPLICATE_PERSON_SEARCH.test(message)) return false;
  return /\b(duplicate scan|scan for duplicates|find duplicates|dedupe|dedup|remove duplicates|run duplicate)\b/i.test(
    message,
  ) || /\b(find|scan)\s+(?:for\s+)?duplicates?\b/i.test(message);
}

export function isOrganizePlanIntent(message: string): boolean {
  if (/\b(organize|sort)\s+(?:my\s+)?(?:search|results|these results)\b/i.test(message)) {
    return false;
  }
  return /\b(organize|sort into folders|move into dated folders|organize files|organize photos)\b/i.test(
    message,
  ) || /\borganize\b[\s\S]{0,30}\b(by year|by month|by day|by type)\b/i.test(message);
}

export function parseOrganizePattern(message: string): {
  pattern: 'year' | 'year-month' | 'year-month-day' | 'type';
  cleanupEmptyDirs?: boolean;
} {
  const text = message.toLowerCase();
  let cleanupEmptyDirs: boolean | undefined;
  if (/\bcleanup empty (?:folders|dirs|directories)\b/i.test(message)) {
    cleanupEmptyDirs = true;
  }
  if (/\b(by day|daily folders|year[- ]month[- ]day)\b/.test(text)) {
    return { pattern: 'year-month-day', cleanupEmptyDirs };
  }
  if (/\b(by type|by file type|photos and videos separate)\b/.test(text)) {
    return { pattern: 'type', cleanupEmptyDirs };
  }
  if (/\b(by year|yearly|per year)\b/.test(text) && !/\b(by month|year[- ]month)\b/.test(text)) {
    return { pattern: 'year', cleanupEmptyDirs };
  }
  if (/\b(by month|year and month|year[- ]month)\b/.test(text)) {
    return { pattern: 'year-month', cleanupEmptyDirs };
  }
  return { pattern: 'year-month', cleanupEmptyDirs };
}

const DESCRIBE_READ_ANALYZE =
  /\banaly[sz]e\b[\s\S]{0,20}\b(what'?s in|what is in|this photo|this image|the photo|the image)\b/i;

const HAS_FACES_FILTER = /\b(has faces|with faces|photos with faces)\b/i;

export function isAnalysisJobIntent(message: string): boolean {
  if (DESCRIBE_READ_ANALYZE.test(message)) return false;
  if (HAS_FACES_FILTER.test(message)) return false;
  return (
    /\b(run analysis|start analysis|ai analysis|analyze (?:selected|these|my selection|this folder|this library|photos|images|my photos|the library))\b/i.test(
      message,
    ) ||
    /\b(detect faces|face detection|find faces in)\b/i.test(message) ||
    /\b(tag scenes|scene tags|auto tag)\b/i.test(message) ||
    /\b(generate captions|ai captions|caption my photos)\b/i.test(message) ||
    /\b(faces only|skip captions)\b/i.test(message) ||
    (/\banaly[sz]e\b/i.test(message) &&
      !/\b(what'?s in|what is in|tell me about)\b/i.test(message))
  );
}

export function parseAnalysisJobArgs(message: string): {
  steps?: {
    faceDetection?: boolean;
    sceneTags?: boolean;
    captions?: boolean;
  };
  facesOnly?: boolean;
} {
  const text = message.toLowerCase();
  const result: ReturnType<typeof parseAnalysisJobArgs> = {};
  if (/\b(faces only|skip captions)\b/i.test(message)) {
    result.facesOnly = true;
    result.steps = { faceDetection: true, sceneTags: false, captions: false };
    return result;
  }
  if (/\b(detect faces|face detection|find faces)\b/i.test(message)) {
    result.steps = { faceDetection: true };
  }
  if (/\b(tag scenes|scene tags|auto tag)\b/i.test(text)) {
    result.steps = { ...result.steps, sceneTags: true };
  }
  if (/\b(generate captions|ai captions|caption my)\b/i.test(message)) {
    result.steps = { ...result.steps, captions: true };
  }
  return result;
}

export function isAnalysisSelectionIntent(message: string): boolean {
  return /\b(analyze selected|analyze these|analyze my selection|analyze selection)\b/i.test(
    message,
  );
}

// --- Generation ---

export function isImageGenerationIntent(message: string): boolean {
  return (
    /\b(reimagine|imagine|generat|create an? (image|picture|photo|drawing|illustration|artwork|portrait)|make an? (image|picture|photo|drawing|portrait)|draw|paint|sketch|render|produce an? (image|picture|photo)|image gen)\b/i.test(
      message,
    ) ||
    /\b(styliz|transform)\b/i.test(message) ||
    /\bturn (it|this|that|the photo) into\b/i.test(message) ||
    /\bmake (it|this|that|the photo) (look|a)\b/i.test(message) ||
    /\bedit (?:this|the|that) (?:photo|image|picture)\s+(?:to|as)\b/i.test(message)
  );
}

export function isVideoGenerationIntent(message: string): boolean {
  if (/\bmotion blur\b/i.test(message)) return false;
  return (
    /\b(generat.*video|create.*video|video gen|make.*video|turn.*into.*video|image.to.video|bring.*to life)\b/i.test(
      message,
    ) ||
    /\banimate\s+(?:this|the|that|it)\s+(?:photo|image|picture)\b/i.test(message) ||
    /\banimate\s+(that|it|the\s+(generated\s+)?(image|picture|photo))\b/i.test(message) ||
    /\b(make|create)\s+(a\s+)?video\s+(from|of)\s+(that|it|the\s+(generated\s+)?(image|picture|photo))\b/i.test(
      message,
    )
  );
}

export function isMediaGenerationIntent(message: string): boolean {
  return isImageGenerationIntent(message) || isVideoGenerationIntent(message);
}

export function refersToLibraryFocusPhoto(
  message: string,
  context?: { focusPhotoId?: string },
): boolean {
  if (/\b(this|current)\s+(photo|image|picture)\b/i.test(message)) return true;
  if (/\bthe photo\b/i.test(message) && context?.focusPhotoId) return true;
  return false;
}

export function isAnimateLastGeneratedImageIntent(message: string): boolean {
  if (!isVideoGenerationIntent(message)) return false;
  return (
    /\b(turn|convert|make)\b[\s\S]{0,30}\b(that|it)\b[\s\S]{0,30}\b(into|to)\b[\s\S]{0,20}\b(a\s+)?video\b/i.test(
      message,
    ) ||
    /\b(turn|convert)\b[\s\S]{0,20}\b(the|that|this)\s+(generated\s+)?(image|picture|photo)\b[\s\S]{0,30}\b(into|to)\b[\s\S]{0,20}\b(a\s+)?video\b/i.test(
      message,
    ) ||
    /\banimate\s+(that|it|the\s+(generated\s+)?(image|picture|photo))\b/i.test(message) ||
    /\b(make|create)\s+(a\s+)?video\s+(from|of)\s+(that|it|the\s+(generated\s+)?(image|picture|photo))\b/i.test(
      message,
    ) ||
    /\bvideo\s+(from|of)\s+(that|it|the\s+(generated\s+)?(image|picture|photo))\b/i.test(message)
  );
}

export function shouldUseLastGeneratedImage(
  session: AssistantSessionState | undefined,
  message: string,
  context?: { focusPhotoId?: string },
): boolean {
  if (!session?.lastGeneratedImage?.jobId) return false;
  if (refersToLibraryFocusPhoto(message, context)) return false;
  return isAnimateLastGeneratedImageIntent(message);
}

export function extractVideoMotionPrompt(message: string): string | undefined {
  let text = message.trim();
  const prefixes = [
    /^(?:please\s+)?(?:now\s+)?(?:turn|convert|make)\s+(?:that|it|the(?:\s+generated)?\s+(?:image|picture|photo))\s+(?:into|to)\s+(?:a\s+)?video(?:\s+(?:where|with|of|showing))?\s*/i,
    /^(?:please\s+)?(?:now\s+)?(?:make|create)\s+(?:a\s+)?video\s+(?:from|of)\s+(?:that|it|the(?:\s+generated)?\s+(?:image|picture|photo))(?:\s+(?:where|with|of|showing))?\s*/i,
    /^(?:please\s+)?(?:now\s+)?animate\s+(?:that|it|the(?:\s+generated)?\s+(?:image|picture|photo))(?:\s+(?:where|with|of|showing))?\s*/i,
    /^(?:please\s+)?(?:now\s+)?(?:turn|convert)\s+(?:that|it)\s+(?:into|to)\s+(?:a\s+)?video(?:\s+(?:where|with|of|showing))?\s*/i,
  ];
  for (const re of prefixes) {
    const match = text.match(re);
    if (match) {
      text = text.slice(match[0].length).trim();
      break;
    }
  }
  text = text.replace(/^[,.:\-–—]\s*/, '').trim();
  return text.length >= 3 ? text : undefined;
}

export function shouldChainImageToVideo(message: string): boolean {
  if (!isImageGenerationIntent(message) || !isVideoGenerationIntent(message)) {
    return false;
  }
  return (
    /\b(turn|convert|make)\b[\s\S]{0,40}\b(into|to)\b[\s\S]{0,20}\b(a\s+)?video\b/i.test(
      message,
    ) ||
    /\b(then|and)\b[\s\S]{0,60}\b(video|animate|animation)\b/i.test(message)
  );
}

// --- Describe ---

export function isDescribeReadIntent(message: string, photoTarget?: string): boolean {
  if (!photoTarget) return false;
  return (
    /\b(describe|what is in|what's in|tell me about|what am i looking at)\b/i.test(message) ||
    /\b(describe|caption)\s+(this|the|current)\s+(photo|image|picture)\b/i.test(message) ||
    /\banaly[sz]e\b[\s\S]{0,20}\b(what'?s in|what is in|this photo|this image)\b/i.test(message)
  );
}

export function isSimilarReadIntent(message: string, photoTarget?: string): boolean {
  if (!photoTarget) return false;
  if (/\bsimilar people\b/i.test(message)) return false;
  return (
    /\b(similar to this|more like this|find similar|like this one|visually similar|same vibe|photos like this)\b/i.test(
      message,
    ) ||
    /\bfind similar\b/i.test(message)
  );
}

// --- List ---

export function isListPeopleIntent(message: string): boolean {
  const text = message.trim().toLowerCase();
  return (
    /\b(list|show|who are|who is in|name)\b.*\bpeople\b/.test(text) ||
    /\bpeople\s+in\s+(my\s+)?library\b/.test(text) ||
    /^list\s+people\b/.test(text) ||
    /\bshow all people\b/.test(text) ||
    /\bname everyone\b/.test(text)
  );
}

export function isListLocationsIntent(message: string): boolean {
  const text = message.trim().toLowerCase();
  return (
    /\b(list|show)\b.*\b(locations?|folders?|backups?|mounted)\b/.test(text) ||
    /^list\s+locations\b/.test(text) ||
    /\bwhere are my photos stored\b/.test(text)
  );
}

// --- LLM tool hint fallback ---

import type { AgentToolId } from '@shared/agentTools';

export function suggestToolForLlm(message: string, people: { name: string }[] = []): AgentToolId {
  if (isMediaGenerationIntent(message)) return 'generateMedia';
  if (isDuplicateScanIntent(message) || isOrganizePlanIntent(message) || isAnalysisJobIntent(message)) {
    return 'libraryAction';
  }
  if (isListPeopleIntent(message) || isListLocationsIntent(message)) return 'listLibrary';
  if (isSearchIntent(message, people)) return 'queryLibrary';
  if (/\b(describe|similar)\b/i.test(message)) return 'describeMedia';
  if (/\b(organize|duplicate|analy[sz]e)\b/i.test(message)) return 'libraryAction';
  return 'queryLibrary';
}

/** Screen tool bias for short phrases on tool screens. */
export function screenToolBias(context?: AssistantScreenContext): 'duplicates' | 'organize' | 'analyze' | null {
  switch (context?.tool) {
    case 'duplicates':
      return 'duplicates';
    case 'organize':
      return 'organize';
    case 'analyze':
      return 'analyze';
    default:
      return null;
  }
}

export function isShortToolScreenPhrase(message: string): boolean {
  const text = message.trim().toLowerCase();
  return /^(scan|scan duplicates|organize|analyze|run analysis|find duplicates)$/.test(text);
}
