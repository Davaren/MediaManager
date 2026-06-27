import type { FaceRecord } from '../../../src/shared/types';
import { cosineSimilarity } from './personMatching';

export interface WeightedFace {
  face: FaceRecord;
  weight: number;
}

/** Pick up to maxSize diverse faces by embedding distance. */
export function selectDiverseGallery(
  weighted: WeightedFace[],
  representativeFaceId: string | undefined,
  maxSize: number,
): FaceRecord[] {
  if (weighted.length <= maxSize) return weighted.map((w) => w.face);

  const byId = new Map(weighted.map((w) => [w.face.id, w]));
  const selected: WeightedFace[] = [];
  const rep = representativeFaceId ? byId.get(representativeFaceId) : undefined;
  if (rep) {
    selected.push(rep);
  } else {
    const top = [...weighted].sort((a, b) => b.weight - a.weight)[0];
    if (top) selected.push(top);
  }

  const remaining = weighted.filter((w) => !selected.some((s) => s.face.id === w.face.id));
  while (selected.length < maxSize && remaining.length > 0) {
    let bestIdx = 0;
    let bestDiversity = -1;
    let bestWeight = -1;
    for (let i = 0; i < remaining.length; i++) {
      const candidate = remaining[i]!;
      let maxSim = 0;
      for (const picked of selected) {
        maxSim = Math.max(maxSim, cosineSimilarity(candidate.face.embedding, picked.face.embedding));
      }
      const diversity = 1 - maxSim;
      if (diversity > bestDiversity || (diversity === bestDiversity && candidate.weight > bestWeight)) {
        bestDiversity = diversity;
        bestWeight = candidate.weight;
        bestIdx = i;
      }
    }
    selected.push(remaining.splice(bestIdx, 1)[0]!);
  }

  return selected.map((w) => w.face);
}
