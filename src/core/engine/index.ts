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

import type { Db } from '../db/types';
import { migrate } from '../db/schema';
import { seedDefaultCategories } from './categories';
import { getSettings, updateSettings } from './settings';

/** Migrates the schema and seeds first-run data. Safe to call on every unlock. */
export async function initDatabase(db: Db): Promise<void> {
  await migrate(db);
  const s = await getSettings(db);
  if (!s.seeded) {
    await db.transaction(async () => {
      await seedDefaultCategories(db);
      await updateSettings(db, { seeded: true });
    });
  }
}
