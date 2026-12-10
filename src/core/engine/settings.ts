import { z } from 'zod';
import type { Db } from '../db/types';
import { audit } from './base';

export const SettingsSchema = z.object({
  baseCurrency: z.string().regex(/^[A-Z]{3}$/).default('SYP'),
  currencies: z.array(z.string().regex(/^[A-Z]{3}$/)).default(['SYP', 'USD', 'EUR']),
  language: z.enum(['ar', 'en']).default('ar'),
  theme: z.enum(['system', 'light', 'dark']).default('system'),
  /** Seconds the app may stay in background before locking (0 = immediately). */
  lockTimeoutSec: z.number().int().min(0).max(3600).default(0),
  biometricEnabled: z.boolean().default(false),
  blockScreenshots: z.boolean().default(true),
  dailyLimit: z.number().int().min(0).nullable().default(null),
  dailyLimitCurrency: z.string().regex(/^[A-Z]{3}$/).nullable().default(null),
  onlineRatesEnabled: z.boolean().default(false),
  autoBackup: z.enum(['off', 'daily', 'weekly']).default('off'),
  autoBackupKeep: z.number().int().min(1).max(60).default(7),
  lastAutoBackupAt: z.string().nullable().default(null),
  weekStartsOn: z.number().int().min(0).max(6).default(6),
  seeded: z.boolean().default(false),
  seededV2: z.boolean().default(false),
  /** Offer the allocation screen right after recording income. */
  smartAllocation: z.boolean().default(true),
});
export type Settings = z.infer<typeof SettingsSchema>;

export async function getSettings(db: Db): Promise<Settings> {
  const rows = await db.all<{ key: string; value: string }>('SELECT key, value FROM settings');
  const raw: Record<string, unknown> = {};
  for (const r of rows) {
    try {
      raw[r.key] = JSON.parse(r.value);
    } catch {
      /* ignore corrupt individual setting; default applies */
    }
  }
  const parsed = SettingsSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  // Fall back key-by-key so one bad value never blocks the app.
  const out = SettingsSchema.parse({});
  const shape = SettingsSchema.shape as Record<string, z.ZodTypeAny>;
  for (const k of Object.keys(shape)) {
    const r = shape[k].safeParse(raw[k]);
    if (r.success) (out as Record<string, unknown>)[k] = r.data;
  }
  return out;
}

export async function updateSettings(db: Db, patch: Partial<Settings>): Promise<Settings> {
  return db.transaction(async () => {
    const before = await getSettings(db);
    const next = SettingsSchema.parse({ ...before, ...patch });
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      await db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [
        k,
        JSON.stringify((next as Record<string, unknown>)[k]),
      ]);
    }
    const changed = Object.keys(patch).filter((k) => k !== 'lastAutoBackupAt');
    if (changed.length) {
      await audit(db, 'update', 'settings', null, pick(before, changed), pick(next, changed));
    }
    return next;
  });
}

function pick(o: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, o[k]]));
}
