import { resolveAssistantPhotoTarget } from '../photoTarget';
import { isDescribeReadIntent, isSimilarReadIntent } from '../lexicon';
import type { AssistantNlInput, AssistantNlMatcher, RouteProposal } from '../types';

export const describeMatcher: AssistantNlMatcher = {
  id: 'describe',
  match(input: AssistantNlInput): RouteProposal | null {
    const text = input.message.trim();
    if (!text) return null;

    const photoTarget = resolveAssistantPhotoTarget(input.context);
    if (!photoTarget) return null;

    if (isDescribeReadIntent(text, photoTarget)) {
      return {
        confidence: 'high',
        reason: 'describe:photo',
        result: {
          kind: 'direct',
          toolCall: {
            tool: 'describeMedia',
            args: { photoId: photoTarget, mode: 'describe' },
          },
          reason: 'describe:photo',
        },
      };
    }

    if (isSimilarReadIntent(text, photoTarget)) {
      return {
        confidence: 'high',
        reason: 'describe:similar',
        result: {
          kind: 'direct',
          toolCall: {
            tool: 'describeMedia',
            args: { photoId: photoTarget, mode: 'similar' },
          },
          reason: 'describe:similar',
        },
      };
    }

    return null;
  },
};
