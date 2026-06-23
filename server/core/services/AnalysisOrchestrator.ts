import type { AnalyzeOptions, AnalyzeResult, AiProgress } from '../../../src/shared/types';
import type { MediaManagerDeps } from '../services/deps';
import type { ScanService } from '../services/ScanService';
import type { FaceProviderContext } from '../ai/faceProvider';

export class AnalysisOrchestrator {
  private analysisRunId = 0;
  private aiAnalysisCancelled = false;
  private aiAnalysisChain: Promise<void> = Promise.resolve();

  constructor(
    private deps: MediaManagerDeps,
    private scan: ScanService,
  ) {}

  cancel(): void {
    this.aiAnalysisCancelled = true;
    this.aiAnalysisChain = Promise.resolve();
    this.analysisRunId++;
  }

  private isRunCancelled(runId: number): boolean {
    return this.aiAnalysisCancelled || runId !== this.analysisRunId;
  }

  async start(
    options: AnalyzeOptions,
    onProgress: (p: AiProgress) => void,
    providerCtx?: FaceProviderContext,
  ): Promise<AnalyzeResult> {
    const { index, settings } = this.deps;
    this.cancel();
    const runId = ++this.analysisRunId;
    this.aiAnalysisCancelled = false;

    const run = async () => {
      if (this.isRunCancelled(runId)) {
        onProgress({ phase: 'done', done: 0, total: 0, label: 'Cancelled' });
        return { analyzed: 0, skipped: 0, failed: 0 };
      }

      let photos;
      if (options.photoIds && options.photoIds.length > 0) {
        photos = options.photoIds
          .map((id) => index.get(id))
          .filter((p): p is NonNullable<typeof p> => p != null);
      } else if (options.locationIds && options.locationIds.length > 0) {
        photos = this.scan.getCandidatesByLocation(options.locationIds);
      } else {
        photos = [];
        for (const batch of this.deps.repositories.catalog.iterPhotoRecords(500, {
          orderBy: 'date-desc',
        })) {
          photos.push(...batch);
        }
      }

      return (await import('../ai/analysisJob')).runAnalysisJob(
        photos,
        settings.get(),
        options,
        onProgress,
        () => this.isRunCancelled(runId),
        providerCtx,
        this.deps.hashStore,
      );
    };

    const result = this.aiAnalysisChain.then(run, run);
    this.aiAnalysisChain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
}
