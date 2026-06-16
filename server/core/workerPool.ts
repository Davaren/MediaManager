import { Worker } from 'worker_threads';

interface WorkerTask<TIn, TOut> {
  input: TIn;
  resolve: (value: TOut) => void;
  reject: (reason: Error) => void;
}

interface WorkerSlot {
  worker: Worker;
  busy: boolean;
}

/**
 * Reuses a fixed number of worker threads instead of spawning one per task.
 * Pool size should come from getPerformanceLimits().workerConcurrency.
 */
export class WorkerPool<TIn, TOut> {
  private slots: WorkerSlot[] = [];
  private pending: WorkerTask<TIn, TOut>[] = [];
  private inFlight = new Map<Worker, WorkerTask<TIn, TOut>>();
  private terminated = false;

  constructor(
    private workerPath: string,
    poolSize: number,
    private parseMessage: (message: unknown, input: TIn) => TOut,
    private parseError: (message: unknown) => string | null,
  ) {
    const size = Math.max(0, poolSize);
    for (let i = 0; i < size; i++) {
      this.slots.push({ worker: this.createWorker(), busy: false });
    }
  }

  get size(): number {
    return this.slots.length;
  }

  run(input: TIn): Promise<TOut> {
    if (this.terminated || this.slots.length === 0) {
      return Promise.reject(new Error('Worker pool is not available'));
    }
    return new Promise((resolve, reject) => {
      this.pending.push({ input, resolve, reject });
      this.dispatch();
    });
  }

  terminate(): void {
    this.terminated = true;
    for (const slot of this.slots) {
      void slot.worker.terminate();
    }
    this.slots = [];
    this.inFlight.clear();
    for (const task of this.pending) {
      task.reject(new Error('Worker pool terminated'));
    }
    this.pending = [];
  }

  private createWorker(): Worker {
    const worker = new Worker(this.workerPath);
    worker.on('message', (message) => this.onMessage(worker, message));
    worker.on('error', (err) => this.onWorkerError(worker, err));
    return worker;
  }

  private slotForWorker(worker: Worker): WorkerSlot | undefined {
    return this.slots.find((s) => s.worker === worker);
  }

  private finishTask(worker: Worker, err: Error | null, message?: unknown): void {
    const slot = this.slotForWorker(worker);
    const task = this.inFlight.get(worker);
    if (!slot || !task) return;

    slot.busy = false;
    this.inFlight.delete(worker);

    if (err) task.reject(err);
    else {
      const errMsg = message !== undefined ? this.parseError(message) : null;
      if (errMsg) task.reject(new Error(errMsg));
      else {
        try {
          task.resolve(this.parseMessage(message, task.input));
        } catch (parseErr) {
          task.reject(parseErr instanceof Error ? parseErr : new Error(String(parseErr)));
        }
      }
    }
    this.dispatch();
  }

  private onMessage(worker: Worker, message: unknown): void {
    this.finishTask(worker, null, message);
  }

  private onWorkerError(worker: Worker, err: Error): void {
    this.finishTask(worker, err);
  }

  private dispatch(): void {
    if (this.terminated) return;

    while (this.pending.length > 0) {
      const idle = this.slots.find((s) => !s.busy);
      if (!idle) return;

      const task = this.pending.shift()!;
      idle.busy = true;
      this.inFlight.set(idle.worker, task);
      idle.worker.postMessage(task.input);
    }
  }
}
