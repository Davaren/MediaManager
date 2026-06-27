import {
  extractPersonNamesFromGenerationMessage,
  parseGenerationRequestMessage,
} from '@shared/assistantSearch';
import {
  MAX_SELECTED_REFERENCE_PHOTOS,
  MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR,
} from '@shared/generationReference';
import { tooManySelectedReply } from '@shared/generationReference';
import { resolveAssistantPhotoTarget } from '../photoTarget';
import {
  extractVideoMotionPrompt,
  isImageGenerationIntent,
  isMediaGenerationIntent,
  isVideoGenerationIntent,
  refersToLibraryFocusPhoto,
  shouldChainImageToVideo,
  shouldUseLastGeneratedImage,
} from '../lexicon';
import type { AssistantNlInput, AssistantNlMatcher, RouteProposal } from '../types';

export const generateMatcher: AssistantNlMatcher = {
  id: 'generate',
  match(input: AssistantNlInput): RouteProposal | null {
    const text = input.message.trim();
    if (!text || !isMediaGenerationIntent(text)) return null;

    const photoTarget = resolveAssistantPhotoTarget(input.context);
    const useLastGenerated = shouldUseLastGeneratedImage(input.session, text, input.context);
    const chain = shouldChainImageToVideo(text);
    const video = isVideoGenerationIntent(text) && !isImageGenerationIntent(text);
    const image = isImageGenerationIntent(text) && !video;

    const parsed = parseGenerationRequestMessage(text, input.people);
    const personNames =
      parsed.personNames ?? extractPersonNamesFromGenerationMessage(text, input.people);

    const selectedCount = input.context?.selectedPhotoIds?.length ?? 0;
    const hasPersonContext = Boolean(input.context?.personId || personNames?.length);
    const maxRefs = hasPersonContext
      ? MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR
      : MAX_SELECTED_REFERENCE_PHOTOS;
    if (selectedCount > maxRefs) {
      return {
        confidence: 'high',
        reason: 'generate:too-many-refs',
        result: {
          kind: 'session',
          response: {
            reply: tooManySelectedReply(selectedCount, maxRefs),
            toolUsed: 'generateMedia',
          },
          reason: 'generate:too-many-refs',
        },
      };
    }

    const args: Record<string, unknown> = {};
    if (chain) args.chainVideo = true;
    if (video || (isVideoGenerationIntent(text) && !image)) {
      args.kind = 'video';
      const motion = extractVideoMotionPrompt(text);
      if (motion) args.prompt = motion;
    } else {
      args.kind = 'image';
    }
    if (parsed.generationPrompt) args.prompt = parsed.generationPrompt;
    else if (!args.prompt && text) args.prompt = text;
    if (personNames?.length) args.personNames = personNames;
    if (parsed.year !== undefined) args.year = parsed.year;
    if (parsed.month !== undefined) args.month = parsed.month;
    if (parsed.relativeDate) args.relativeDate = parsed.relativeDate;
    if (useLastGenerated) args.referenceGeneratedImage = true;
    else if (photoTarget && refersToLibraryFocusPhoto(text, input.context)) {
      args.referencePhotoId = photoTarget;
    }

    return {
      confidence: 'high',
      reason: 'generate:media',
      result: {
        kind: 'direct',
        toolCall: { tool: 'generateMedia', args },
        reason: 'generate:media',
      },
    };
  },
};
