import { useEffect, useRef } from 'react';
import { useOrchestrationPublish } from './OrchestrationProvider';
import { shouldReloadFaceOverlay, viewerOrchestrationRefs } from './viewerOrchestrationRefs';

interface Props {
  openPhotoId: string | null;
}

/** Registers viewer orchestration handlers without pulling viewers into scan/catalog refresh loops. */
export function ViewerOrchestrationBridge({ openPhotoId }: Props) {
  const { registerHandlers } = useOrchestrationPublish();
  const openPhotoIdRef = useRef(openPhotoId);
  openPhotoIdRef.current = openPhotoId;

  useEffect(() => {
    return registerHandlers({
      reloadFaceOverlay: (photoId) => {
        if (!shouldReloadFaceOverlay(openPhotoIdRef.current, photoId)) return;
        viewerOrchestrationRefs.reloadFaceOverlay.current?.(photoId);
      },
      handlePreviewDetailsRequested: (tab, expanded) => {
        viewerOrchestrationRefs.handlePreviewDetailsRequested.current?.(tab, expanded);
      },
    });
  }, [registerHandlers]);

  return null;
}
