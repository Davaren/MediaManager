import { locationDisplayName } from '../format';
import type { BackgroundTask, ManagedLocation } from '../shared/types';
import type { NavAction } from '@shell/nav/types';

/** Navigation target when the user chooses View on a background task. */
export function getTaskViewNavAction(
  task: BackgroundTask,
  locations: ManagedLocation[] = [],
): NavAction | null {
  switch (task.kind) {
    case 'dupe-scan':
    case 'dupe-trash':
      return { type: 'tool', tool: 'duplicates' };
    case 'organize-apply':
      return { type: 'tool', tool: 'organize' };
    case 'ai-analysis':
      return { type: 'tool', tool: 'analyze' };
    case 'image-repair':
      return { type: 'tool', tool: 'repair' };
    case 'image-straighten':
      return { type: 'tool', tool: 'straighten' };
    case 'metadata-embed':
      return { type: 'tool', tool: 'embed-metadata' };
    case 'phone-backup-export':
      return { type: 'tool', tool: 'phone-backup-export' };
    case 'source-scan': {
      if (!task.locationId) return null;
      const loc = locations.find((l) => l.id === task.locationId);
      return {
        type: 'library',
        locationId: task.locationId,
        title: loc ? locationDisplayName(loc) : undefined,
      };
    }
    default:
      return null;
  }
}

export function canViewCompletedTask(task: BackgroundTask): boolean {
  return (
    task.status === 'completed' &&
    (task.kind === 'dupe-scan' ||
      task.kind === 'organize-apply' ||
      task.kind === 'ai-analysis' ||
      task.kind === 'image-repair' ||
      task.kind === 'image-straighten' ||
      task.kind === 'metadata-embed' ||
      task.kind === 'phone-backup-export')
  );
}
