/**
 * Opens the SQLCipher-encrypted database with a raw 256-bit key and exposes it
 * through the engine's Db contract.
 */
import * as SQLite from 'expo-sqlite';
import { File } from 'expo-file-system';
import { withTransactions, type Db, type SqlParam } from '../core/db/types';
import { initDatabase } from '../core/engine';
import { sqlcipherKeyPragma } from '../core/security/crypto';

export const DB_NAME = 'mizan.db';

let current: { raw: SQLite.SQLiteDatabase; db: Db } | null = null;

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
    await initDatabase(db);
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

