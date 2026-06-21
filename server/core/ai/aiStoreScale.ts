/** Storage backend selection for AI and catalog stores. */
export interface AiStoreShardPlan {
  faces: 'json' | 'sqlite';
  analysis: 'json' | 'sqlite';
  people: 'json' | 'sqlite';
  /** Photo index + metadata remain JSON until catalog migration (phase 4). */
  catalog: 'json' | 'sqlite';
}

export const DEFAULT_AI_STORE_SHARD_PLAN: AiStoreShardPlan = {
  faces: 'sqlite',
  analysis: 'sqlite',
  people: 'sqlite',
  catalog: 'sqlite',
};
