import type { BackgroundTask, BackgroundTaskKind, BackgroundTaskStatus } from '../shared/types';

export const orchestrationFindTaskRef: {
  current: (kind: BackgroundTaskKind, status?: BackgroundTaskStatus) => BackgroundTask | undefined;
} = {
  current: () => undefined,
};
