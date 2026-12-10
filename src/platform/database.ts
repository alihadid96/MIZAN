/**
 * Opens the SQLCipher-encrypted database with a raw 256-bit key and exposes it
 * through the engine's Db contract.
 */
import * as SQLite from 'expo-sqlite';
import { concatBytes } from '@noble/hashes/utils';
import { sha256 } from '@noble/hashes/sha2';
import { Directory, File, Paths } from 'expo-file-system';
import { encryptBackup, snapshot } from '../core/backup/backup';
import { withTransactions, type Db, type SqlParam } from '../core/db/types';
import { initDatabase } from '../core/engine';
import { sqlcipherKeyPragma } from '../core/security/crypto';

export const DB_NAME = 'mizan.db';

let current: { raw: SQLite.SQLiteDatabase; db: Db } | null = null;
/** Key for on-device safety backups, derived from the DB key; held only while unlocked. */
let localKey: Uint8Array | null = null;

const LOCAL_SALT = '6d697a616e2d6c6f63616c2d6b657931'; // fixed marker: the key is not password-derived
export function deriveLocalBackupKey(dek: Uint8Array): Uint8Array {
  return sha256(concatBytes(new TextEncoder().encode('mizan-local-backup-v1'), dek));
}

export function getLocalBackupKey(): Uint8Array | null {
  return localKey;
}

/** Encrypted pre-migration snapshot in the app's private folder (restorable from Backup > Safety backups). */
async function writeMigrationBackup(db: Db, from: number): Promise<void> {
  if (!localKey) throw new Error('migration_backup_failed');
  const payload = await snapshot(db, `schema-v${from}`);
  const bytes = await encryptBackup(payload, { key: localKey, salt: LOCAL_SALT, iter: 10_000 });
  const dir = new Directory(Paths.document, 'safety-backups');
  if (!dir.exists) dir.create({ intermediates: true });
  const f = new File(dir, `pre-migration-v${from}-${new Date().toISOString().replace(/[:.]/g, '-')}.mizan`);
  f.create();
  await f.write(bytes);
  if (!f.exists || f.size !== bytes.length) throw new Error('migration_backup_failed');
}

export class DatabaseOpenError extends Error {
  constructor(public code: 'sqlcipher_missing' | 'wrong_key' | 'open_failed', cause?: unknown) {
    super(code);
    (this as { cause?: unknown }).cause = cause;
  }
}

function dbDirUri(): string {
  const d = String(SQLite.defaultDatabaseDirectory);
  return d.startsWith('file:') ? d : `file://${d}`;
}

export function databaseFile(suffix = ''): File {
  return new File(dbDirUri(), DB_NAME + suffix);
}

export function databaseExists(): boolean {
  try {
    return databaseFile().exists;
  } catch {
    return false;
  }
}

function adapter(raw: SQLite.SQLiteDatabase): Db {
  const p = (x?: SqlParam[]) => (x ?? []) as SQLite.SQLiteBindParams;
  return withTransactions({
    async run(sql, params) {
      const r = await raw.runAsync(sql, p(params));
      return { changes: r.changes, lastInsertRowId: r.lastInsertRowId };
    },
    all: (sql, params) => raw.getAllAsync(sql, p(params)),
    first: (sql, params) => raw.getFirstAsync(sql, p(params)),
    exec: (sql) => raw.execAsync(sql),
  });
}

export async function openEncryptedDatabase(dek: Uint8Array): Promise<Db> {
  await closeDatabase();
  let raw: SQLite.SQLiteDatabase;
  try {
    raw = await SQLite.openDatabaseAsync(DB_NAME, { useNewConnection: true });
  } catch (e) {
    throw new DatabaseOpenError('open_failed', e);
  }
  try {
    // Refuse to run unencrypted: PRAGMA key is a silent no-op without SQLCipher.
    const cipher = await raw.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
    if (!cipher?.cipher_version) throw new DatabaseOpenError('sqlcipher_missing');
    await raw.execAsync(sqlcipherKeyPragma(dek));
    try {
      await raw.getFirstAsync('SELECT count(*) FROM sqlite_master');
    } catch (e) {
      throw new DatabaseOpenError('wrong_key', e);
    }
    await raw.execAsync('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON;');
    const db = adapter(raw);
    localKey = deriveLocalBackupKey(dek);
    // Before any schema upgrade, save an encrypted snapshot of the existing data (aborts the upgrade if it fails).
    await initDatabase(db, { beforeUpgrade: (from) => writeMigrationBackup(db, from) });
    current = { raw, db };
    return db;
  } catch (e) {
    await raw.closeAsync().catch(() => undefined);
    throw e;
  }
}

export function getDb(): Db {
  if (!current) throw new Error('database_locked');
  return current.db;
}

export function isOpen(): boolean {
  return current != null;
}

export async function closeDatabase(): Promise<void> {
  localKey?.fill(0);
  localKey = null;
  if (!current) return;
  const c = current;
  current = null;
  await c.raw.closeAsync().catch(() => undefined);
}

/** Removes the database files (used only when the user explicitly erases all data). */
export async function deleteDatabaseFiles(): Promise<void> {
  await closeDatabase();
  try {
    await SQLite.deleteDatabaseAsync(DB_NAME);
  } catch {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      const f = databaseFile(suffix);
      if (f.exists) f.delete();
    }
  }
}

