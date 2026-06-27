/** Limits concurrent async work to cap peak memory from decoders. */
export class AsyncSemaphore {
  private queue: (() => void)[] = [];
  private active = 0;

  constructor(private max: number) {}

  getMax(): number {
    return this.max;
  }

  setMax(n: number): void {
    this.max = Math.max(1, n);
    while (this.active < this.max && this.queue.length > 0) {
      const next = this.queue.shift();
      if (next) next();
    }
  }

  async acquire<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

export const ioSemaphore = new AsyncSemaphore(8);
export const decodeSemaphore = new AsyncSemaphore(4);
/** ffmpeg poster-frame extraction — separate from image decode for higher throughput. */
export const videoThumbSemaphore = new AsyncSemaphore(6);
/** Background thumbnail pre-generation — kept low so on-demand thumbs stay responsive. */
export const thumbPregenSemaphore = new AsyncSemaphore(1);
export const repairSemaphore = new AsyncSemaphore(3);
export const onnxInferenceSemaphore = new AsyncSemaphore(1);
export const clipInferenceSemaphore = new AsyncSemaphore(1);
export const captionSemaphore = new AsyncSemaphore(2);
/** Serializes Library Assistant LLM calls — separate from batch captions. */
export const agentSemaphore = new AsyncSemaphore(1);
/** Serializes analysis store writes when photos are processed in parallel. */
export const analysisStoreSemaphore = new AsyncSemaphore(1);

export interface SemaphoreLimits {
  decodeConcurrency: number;
  ioConcurrency: number;
  repairConcurrency: number;
  captionConcurrency: number;
}

export function applySemaphoreLimits(limits: SemaphoreLimits): void {
  decodeSemaphore.setMax(limits.decodeConcurrency);
  ioSemaphore.setMax(limits.ioConcurrency);
  repairSemaphore.setMax(limits.repairConcurrency);
  captionSemaphore.setMax(limits.captionConcurrency);
}
