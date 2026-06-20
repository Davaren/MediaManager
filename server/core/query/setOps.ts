export function intersectSets(sets: Set<string>[]): Set<string> {
  if (sets.length === 0) return new Set();
  const sorted = [...sets].sort((a, b) => a.size - b.size);
  let result = new Set(sorted[0]);
  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i]!;
    const narrowed = new Set<string>();
    for (const id of result) {
      if (next.has(id)) narrowed.add(id);
    }
    result = narrowed;
    if (result.size === 0) break;
  }
  return result;
}

export function unionSets(sets: Set<string>[]): Set<string> {
  const result = new Set<string>();
  for (const s of sets) {
    for (const id of s) result.add(id);
  }
  return result;
}
