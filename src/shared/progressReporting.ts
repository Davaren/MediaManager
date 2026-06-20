/** Report item progress often enough for UI without flooding events. */
export function shouldReportItemProgress(
  done: number,
  total: number,
  interval = 25,
): boolean {
  return done === 1 || done === total || done % interval === 0;
}
