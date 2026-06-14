import { flushAnalysisStore } from './analysisStore';
import { flushFacesStore } from './facesStore';

export async function flushAiStores(): Promise<void> {
  await Promise.all([flushAnalysisStore(), flushFacesStore()]);
}
