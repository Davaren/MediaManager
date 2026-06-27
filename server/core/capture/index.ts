export type {
  CaptureConfidence,
  CaptureSource,
  CaptureTaken,
  EmbeddedCaptureHint,
  ResolveCaptureInput,
} from '../../../src/shared/captureTaken';
export { captureConfidenceForSource } from '../../../src/shared/captureTaken';
export { captureDateFromExifRecord, IMAGE_EMBEDDED_EXIF_PICK } from './imageEmbedded';
export {
  readVideoEmbeddedCapture,
  supportsVideoContainerDate,
  videoEmbeddedFromMs,
} from './videoEmbedded';
export { filesystemMinCaptureMs } from './filesystem';
export { resolveCaptureTaken } from './resolve';
export {
  readPreserveMetadata,
  rotatedFilePipeline,
  withPreservedMetadata,
} from './preserveMetadata';
