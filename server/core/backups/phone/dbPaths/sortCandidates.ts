import type { DbPathCandidate, DbPathPattern } from './types';

/** Compare semver-like productVersion (major.minor) against minProductVersion. */
export function productVersionMeetsMin(
  productVersion: string | undefined,
  minProductVersion: string | undefined,
): boolean {
  if (!minProductVersion) return true;
  if (!productVersion) return false;
  const parse = (v: string) => v.split('.').map((n) => parseInt(n, 10) || 0);
  const [maj, min = 0] = parse(productVersion);
  const [reqMaj, reqMin = 0] = parse(minProductVersion);
  if (maj !== reqMaj) return maj > reqMaj;
  return min >= reqMin;
}

export function productVersionMeetsMax(
  productVersion: string | undefined,
  maxProductVersion: string | undefined,
): boolean {
  if (!maxProductVersion) return true;
  if (!productVersion) return true;
  const parse = (v: string) => v.split('.').map((n) => parseInt(n, 10) || 0);
  const [maj, min = 0] = parse(productVersion);
  const [maxMaj, maxMin = 0] = parse(maxProductVersion);
  if (maj !== maxMaj) return maj < maxMaj;
  return min <= maxMin;
}

export function iosDbCandidateMatchesVersion(
  productVersion: string | undefined,
  candidate: DbPathCandidate,
): boolean {
  return (
    productVersionMeetsMin(productVersion, candidate.minProductVersion) &&
    productVersionMeetsMax(productVersion, candidate.maxProductVersion)
  );
}

export function sortIosDbCandidates(
  candidates: DbPathCandidate[],
  productVersion?: string,
): DbPathCandidate[] {
  return [...candidates].sort((a, b) => {
    const aMin = a.minProductVersion;
    const bMin = b.minProductVersion;
    const aOk = productVersionMeetsMin(productVersion, aMin);
    const bOk = productVersionMeetsMin(productVersion, bMin);
    if (aOk !== bOk) return aOk ? -1 : 1;
    if (aMin && !bMin) return -1;
    if (!aMin && bMin) return 1;
    if (aMin && bMin) {
      const parse = (v: string) => parseFloat(v) || 0;
      return parse(bMin) - parse(aMin);
    }
    return 0;
  });
}

export function sortAndroidDbPatterns(
  patterns: DbPathPattern[],
  abVersion?: number,
): DbPathPattern[] {
  return [...patterns].sort((a, b) => {
    const aOk = !a.minAbVersion || (abVersion !== undefined && abVersion >= a.minAbVersion);
    const bOk = !b.minAbVersion || (abVersion !== undefined && abVersion >= b.minAbVersion);
    if (aOk !== bOk) return aOk ? -1 : 1;
    return (b.minAbVersion ?? 0) - (a.minAbVersion ?? 0);
  });
}
