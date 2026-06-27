import type { AssistantScreenContext } from '@shared/types';

/** Focus photo or sole grid selection for describe/generate reference. */
export function resolveAssistantPhotoTarget(context?: AssistantScreenContext): string | undefined {
  if (context?.focusPhotoId) return context.focusPhotoId;
  const selected = context?.selectedPhotoIds;
  if (selected?.length === 1) return selected[0];
  return undefined;
}
