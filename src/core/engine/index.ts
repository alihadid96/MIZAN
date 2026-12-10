export * from './base';
export * from './settings';
export * from './wallets';
export * from './categories';
export * from './transactions';
export * from './fx';
export * from './budgets';
export * from './savings';
export * from './debts';
export * from './recurring';
export * from './reports';
export * from './integrity';
export * from './allocations';
export * from './position';
export * from './incomeSources';
export * from './commitments';
export * from './donations';
export * from './planning';
export * from './insights';

import type { Db } from '../db/types';
import { migrate, type MigrateOptions } from '../db/schema';
import { seedAllocationCategories } from './allocations';
import { seedCategoryFlagsV2, seedDefaultCategories } from './categories';
import { getSettings, updateSettings } from './settings';

/** Migrates the schema and seeds first-run data. Safe to call on every unlock. */
export async function initDatabase(db: Db, opts: MigrateOptions = {}): Promise<{ from: number; to: number }> {
  const r = await migrate(db, opts);
  await ensureSeeds(db);
  return r;
}

/** Idempotent seeding (also run after restoring an older backup). */
export async function ensureSeeds(db: Db): Promise<void> {
  const s = await getSettings(db);
  if (!s.seeded) {
    await db.transaction(async () => {
      await seedDefaultCategories(db);
      await updateSettings(db, { seeded: true });
    });
  }
  if (!s.seededV2) {
    await db.transaction(async () => {
      await seedCategoryFlagsV2(db);
      await seedAllocationCategories(db);
      await updateSettings(db, { seededV2: true });
    });
  }
}
