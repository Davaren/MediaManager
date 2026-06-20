import type { AssistantScreenContext, AssistantSessionState } from './types';

export function isImageGenerationIntent(message: string): boolean {
  return /\b(reimagine|imagine|generat|create an? (image|picture|photo|drawing|illustration|artwork)|make an? (image|picture|photo|drawing)|image gen|edit.*(photo|image|picture)|transform|styliz|turn (it|this|that|the photo) into|make (it|this|that|the photo) (look|a))\b/i.test(
    message,
  );
}

export function isVideoGenerationIntent(message: string): boolean {
  return /\b(generat.*video|create.*video|video gen|animate|make.*video|turn.*into.*video|image.to.video|motion|bring.*to life)\b/i.test(
    message,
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

export function isListPeopleIntent(message: string): boolean {
  const text = message.trim().toLowerCase();
  return (
    /\b(list|show|who are|who is in|name)\b.*\bpeople\b/.test(text) ||
    /\bpeople\s+in\s+(my\s+)?library\b/.test(text) ||
    /^list\s+people\b/.test(text)
  );
}

export function isListLocationsIntent(message: string): boolean {
  const text = message.trim().toLowerCase();
  return (
    /\b(list|show)\b.*\b(locations?|folders?|backups?|mounted)\b/.test(text) ||
    /^list\s+locations\b/.test(text)
  );
}

export function isDescribeFocusIntent(message: string, context?: AssistantScreenContext): boolean {
  if (!context?.focusPhotoId) return false;
  return /\b(describe|what is in|tell me about)\b.*\b(this|current)\s+(photo|image)\b/i.test(
    message,
  ) || /\b(describe|caption)\s+(this|the)\s+(photo|image)\b/i.test(message);
}

export function isSimilarFocusIntent(message: string, context?: AssistantScreenContext): boolean {
  if (!context?.focusPhotoId) return false;
  return /\b(similar to this|more like this|find similar)\b/i.test(message);
}
