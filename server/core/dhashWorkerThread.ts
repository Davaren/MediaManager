import { parentPort } from 'worker_threads';
import { computeDhashFromPath } from './photoDhashSharp';

parentPort?.on('message', (inputPath: string) => {
  void computeDhashFromPath(inputPath)
    .then((dhash) => parentPort?.postMessage({ dhash }))
    .catch((err) => parentPort?.postMessage({ error: String((err as Error)?.message ?? err) }));
});
