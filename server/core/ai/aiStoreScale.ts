/** Future migration path when JSON store rewrites become a bottleneck. */
export interface AiStoreShardPlan {
  faces: 'json' | 'sqlite';
  analysis: 'json' | 'sqlite';
  people: 'json' | 'sqlite';
}

export const DEFAULT_AI_STORE_SHARD_PLAN: AiStoreShardPlan = {
  faces: 'json',
  analysis: 'json',
  people: 'json',
};
