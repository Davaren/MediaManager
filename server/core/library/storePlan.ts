import { DEFAULT_AI_STORE_SHARD_PLAN, type AiStoreShardPlan } from '../ai/aiStoreScale';

let plan: AiStoreShardPlan = { ...DEFAULT_AI_STORE_SHARD_PLAN };

export function getStoreShardPlan(): AiStoreShardPlan {
  return plan;
}

export function setStoreShardPlan(next: AiStoreShardPlan): void {
  plan = { ...next };
}

export function useSqliteLibrary(): boolean {
  return plan.faces === 'sqlite' || plan.analysis === 'sqlite' || plan.people === 'sqlite';
}

export function useSqliteAnalysis(): boolean {
  return plan.analysis === 'sqlite';
}

export function useSqliteFaces(): boolean {
  return plan.faces === 'sqlite';
}

export function useSqlitePeople(): boolean {
  return plan.people === 'sqlite';
}

export function useSqliteQueryIndex(): boolean {
  return useSqliteLibrary();
}

export function isCatalogMigrationDeferred(): boolean {
  return plan.catalog === 'json';
}

export function useSqliteCatalog(): boolean {
  return plan.catalog === 'sqlite';
}
