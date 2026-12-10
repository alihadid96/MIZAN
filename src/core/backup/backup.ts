/**
 * Encrypted backup format (.mizan):
 *
 *   "MIZANBK1" | uint32 BE header length | header JSON (UTF-8) | AES-256-GCM ciphertext
 *
 * The header (KDF params, salt, nonce, metadata) is authenticated as GCM AAD.
 * The plaintext is gzip(JSON payload). The payload carries a SHA-256 checksum
 * of its data section, verified on every import.
 */
import { gunzipSync, gzipSync } from 'fflate';
import { z } from 'zod';
import type { Db } from '../db/types';
import { BACKUP_TABLES, LATEST_SCHEMA_VERSION, type BackupTable } from '../db/schema';
import { audit } from '../engine/base';
import { checkIntegrity } from '../engine/integrity';
import { ensureSeeds } from '../engine/index';
import { gcm } from '@noble/ciphers/aes';
import { aesGcmDecrypt, deriveKey, KDF_ITERATIONS_BACKUP, sha256Hex } from '../security/crypto';
import { fromHex, nowIso, randomBytes, toHex } from '../util';

const MAGIC = 'MIZANBK1';
const enc = new TextEncoder();
const dec = new TextDecoder();

/** Settings that describe this device, not the user's finances — kept on restore. */
const DEVICE_SETTINGS = ['biometricEnabled', 'lastAutoBackupAt', 'autoBackup'];

export const BackupHeader = z.object({
  v: z.literal(1),
  app: z.literal('mizan'),
  kdf: z.literal('pbkdf2-sha256'),
  iter: z.number().int().min(10_000).max(5_000_000),
  salt: z.string().regex(/^[0-9a-f]{32}$/),
  nonce: z.string().regex(/^[0-9a-f]{24}$/),
  createdAt: z.string(),
  schemaVersion: z.number().int().min(1),
  compression: z.literal('gzip'),
});
export type BackupHeader = z.infer<typeof BackupHeader>;

const Row = z.record(z.string(), z.union([z.string(), z.number(), z.null()]));
export const BackupPayload = z.object({
  format: z.literal('mizan-backup'),
  version: z.literal(1),
  schemaVersion: z.number().int().min(1),
  createdAt: z.string(),
  appVersion: z.string(),
  checksum: z.string().regex(/^[0-9a-f]{64}$/),
  counts: z.record(z.string(), z.number().int().min(0)),
  // Tables added in later schema versions are optional so older backups still restore.
  data: z.object(Object.fromEntries(BACKUP_TABLES.map((t) => [t, z.array(Row).default([])])) as unknown as Record<BackupTable, z.ZodDefault<z.ZodArray<typeof Row>>>),
});
export type BackupPayload = z.infer<typeof BackupPayload>;

export class BackupError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export async function snapshot(db: Db, appVersion: string): Promise<BackupPayload> {
  const data = {} as BackupPayload['data'];
  const counts: Record<string, number> = {};
  // Works on any schema version (used for the pre-migration safety backup of an older database).
  const version = (await db.first<{ user_version: number }>('PRAGMA user_version'))?.user_version ?? LATEST_SCHEMA_VERSION;
  const existing = new Set((await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'")).map((r) => r.name));
  for (const t of BACKUP_TABLES) {
    if (!existing.has(t)) {
      data[t] = [];
      counts[t] = 0;
      continue;
    }
    const rows = await db.all<Record<string, string | number | null>>(`SELECT * FROM ${t} ORDER BY rowid`);
    data[t] = rows;
    counts[t] = rows.length;
  }
  return {
    format: 'mizan-backup',
    version: 1,
    schemaVersion: version || LATEST_SCHEMA_VERSION,
    createdAt: nowIso(),
    appVersion,
    checksum: sha256Hex(JSON.stringify(data)),
    counts,
    data,
  };
}

export type BackupKey = { password: string } | { key: Uint8Array; salt: string; iter: number };

/** Pre-derives a key so scheduled backups can run without asking for the password. */
export async function deriveBackupKey(password: string): Promise<{ key: Uint8Array; salt: string; iter: number }> {
  const salt = toHex(randomBytes(16));
  return { key: await deriveKey(password, fromHex(salt), KDF_ITERATIONS_BACKUP), salt, iter: KDF_ITERATIONS_BACKUP };
}

export async function encryptBackup(payload: BackupPayload, k: BackupKey): Promise<Uint8Array> {
  const material = 'password' in k ? await deriveBackupKey(k.password) : k;
  const plain = gzipSync(enc.encode(JSON.stringify(payload)), { level: 6 });
  const nonce = randomBytes(12);
  const header: BackupHeader = {
    v: 1, app: 'mizan', kdf: 'pbkdf2-sha256', iter: material.iter, salt: material.salt, nonce: toHex(nonce),
    createdAt: payload.createdAt, schemaVersion: payload.schemaVersion, compression: 'gzip',
  };
  const headerBytes = enc.encode(JSON.stringify(header));
  const prefix = new Uint8Array(MAGIC.length + 4 + headerBytes.length);
  prefix.set(enc.encode(MAGIC), 0);
  new DataView(prefix.buffer).setUint32(MAGIC.length, headerBytes.length, false);
  prefix.set(headerBytes, MAGIC.length + 4);
  const ct = gcm(material.key, nonce, prefix).encrypt(plain);
  const out = new Uint8Array(prefix.length + ct.length);
  out.set(prefix, 0);
  out.set(ct, prefix.length);
  return out;
}

export function readHeader(file: Uint8Array): { header: BackupHeader; prefix: Uint8Array; ct: Uint8Array } {
  if (file.length < MAGIC.length + 4 || dec.decode(file.subarray(0, MAGIC.length)) !== MAGIC) throw new BackupError('not_a_backup');
  const len = new DataView(file.buffer, file.byteOffset, file.byteLength).getUint32(MAGIC.length, false);
  if (len > 4096 || MAGIC.length + 4 + len > file.length) throw new BackupError('corrupt_backup');
  const prefix = file.subarray(0, MAGIC.length + 4 + len);
  let header: BackupHeader;
  try {
    header = BackupHeader.parse(JSON.parse(dec.decode(prefix.subarray(MAGIC.length + 4))));
  } catch {
    throw new BackupError('corrupt_backup');
  }
  return { header, prefix, ct: file.subarray(prefix.length) };
}

/** Decrypts and fully verifies a backup without touching the database. Accepts a password or a raw 32-byte key. */
export async function decryptBackup(file: Uint8Array, secret: string | Uint8Array): Promise<BackupPayload> {
  const { header, prefix, ct } = readHeader(file);
  const key = typeof secret === 'string' ? await deriveKey(secret, fromHex(header.salt), header.iter) : secret.slice();
  let plain: Uint8Array;
  try {
    plain = aesGcmDecrypt(key, fromHex(header.nonce), ct, prefix);
  } catch {
    throw new BackupError('wrong_password_or_tampered');
  } finally {
    key.fill(0);
  }
  let payload: BackupPayload;
  try {
    payload = BackupPayload.parse(JSON.parse(dec.decode(gunzipSync(plain))));
  } catch {
    throw new BackupError('corrupt_backup');
  }
  if (sha256Hex(JSON.stringify(payload.data)) !== payload.checksum) throw new BackupError('checksum_mismatch');
  if (payload.schemaVersion > LATEST_SCHEMA_VERSION) throw new BackupError('backup_from_newer_app');
  for (const t of BACKUP_TABLES) if ((payload.counts[t] ?? 0) !== payload.data[t].length) throw new BackupError('count_mismatch');
  return payload;
}

/** Brings an older payload up to the current schema. */
function upgradePayload(p: BackupPayload): BackupPayload {
  if (p.schemaVersion < 2) {
    // v2 accounting fix: recurring income/expense rules no longer auto-post; transfers do.
    p = { ...p, data: { ...p.data, recurring_rules: p.data.recurring_rules.map((r) => ({ ...r, auto_post: r.type === 'transfer' ? 1 : 0 })) } };
    // Re-run v2 seeding (allocation categories, category flags) after restore.
    p = { ...p, data: { ...p.data, settings: p.data.settings.filter((r) => r.key !== 'seededV2') } };
  }
  return p;
}

/**
 * Replaces ALL financial data with the backup, atomically. Any constraint
 * violation or failed integrity check rolls everything back, leaving the
 * current data untouched. The caller must have made a safety backup first.
 */
export async function restoreSnapshot(db: Db, payload: BackupPayload): Promise<void> {
  const p = upgradePayload(payload);
  await db.transaction(async () => {
    const keepSettings = await db.all<{ key: string; value: string }>(
      `SELECT key, value FROM settings WHERE key IN (${DEVICE_SETTINGS.map(() => '?').join(',')})`,
      DEVICE_SETTINGS,
    );
    for (const t of [...BACKUP_TABLES].reverse()) await db.run(`DELETE FROM ${t}`);
    await db.run("DELETE FROM sqlite_sequence WHERE name='audit_log'").catch(() => undefined);

    for (const t of BACKUP_TABLES) {
      const cols = (await db.all<{ name: string }>(`PRAGMA table_info(${t})`)).map((c) => c.name);
      let rows = p.data[t];
      if (t === 'categories') rows = [...rows].sort((a, b) => (a.parent_id == null ? 0 : 1) - (b.parent_id == null ? 0 : 1));
      if (t === 'settings') rows = rows.filter((r) => !DEVICE_SETTINGS.includes(String(r.key)));
      for (const row of rows) {
        const keys = Object.keys(row);
        for (const k of keys) if (!cols.includes(k)) throw new BackupError(`unknown_column:${t}.${k}`);
        await db.run(
          `INSERT INTO ${t} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
          keys.map((k) => row[k]),
        );
      }
    }
    for (const s of keepSettings) {
      await db.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [s.key, s.value]);
    }
    if (p.schemaVersion < LATEST_SCHEMA_VERSION) await ensureSeeds(db);
    const report = await checkIntegrity(db);
    if (!report.ok) throw new BackupError('restored_data_failed_integrity');
    await audit(db, 'restore', 'backup', null, null, { createdAt: p.createdAt, counts: p.counts });
  });
}

export function summarize(p: BackupPayload) {
  return {
    createdAt: p.createdAt,
    appVersion: p.appVersion,
    wallets: p.counts.wallets ?? 0,
    transactions: p.counts.transactions ?? 0,
    categories: p.counts.categories ?? 0,
    budgets: p.counts.budgets ?? 0,
    goals: p.counts.savings_goals ?? 0,
    debts: p.counts.debts ?? 0,
    rates: p.counts.exchange_rates ?? 0,
    rules: p.counts.recurring_rules ?? 0,
  };
}

export function backupFileName(date = new Date()): string {
  const s = date.toISOString().replace(/[:T]/g, '-').slice(0, 16);
  return `mizan-backup-${s}.mizan`;
}
