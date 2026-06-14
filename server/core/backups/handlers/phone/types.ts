import type { ReadonlyDb } from '../../../sqlite/readonlyDb';
import type { PhoneDb } from './dbUtils';

export interface PhoneSchemaHandler<TArgs, TResult> {
  readonly id: string;
  canHandle(db: PhoneDb): boolean;
  read(db: PhoneDb, args: TArgs): TResult;
}

export function pickSchemaHandler<TArgs, TResult>(
  handlers: PhoneSchemaHandler<TArgs, TResult>[],
  db: PhoneDb,
): PhoneSchemaHandler<TArgs, TResult> | null {
  return handlers.find((h) => h.canHandle(db)) ?? null;
}

export type { ReadonlyDb };
