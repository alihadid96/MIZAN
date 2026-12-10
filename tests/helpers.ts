import { randomBytes as nodeRandom } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { withTransactions, type Db, type SqlParam } from '../src/core/db/types';
import { initDatabase } from '../src/core/engine';
import { setRandomSource } from '../src/core/util';

setRandomSource((n) => new Uint8Array(nodeRandom(n)));

/** In-memory SQLite implementing the same Db contract as the app's SQLCipher adapter. */
export async function makeDb(): Promise<Db> {
  const db = makeRawDb();
  await initDatabase(db);
  return db;
}

/** Bare database with no schema (for migration tests). */
export function makeRawDb(): Db {
  const raw = new DatabaseSync(':memory:');
  const norm = (p?: SqlParam[]) => (p ?? []) as (string | number | null)[];
  const db = withTransactions({
    async run(sql, p) {
      const r = raw.prepare(sql).run(...norm(p));
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    async all<T>(sql: string, p?: SqlParam[]) {
      return raw.prepare(sql).all(...norm(p)) as T[];
    },
    async first<T>(sql: string, p?: SqlParam[]) {
      return (raw.prepare(sql).get(...norm(p)) as T | undefined) ?? null;
    },
    async exec(sql) {
      raw.exec(sql);
    },
  });
  return db;
}
