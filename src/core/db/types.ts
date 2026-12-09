/**
 * Minimal database contract used by the financial engine.
 * The app implements it with expo-sqlite (SQLCipher); tests use node:sqlite.
 * Keeping the engine behind this interface keeps it independent from the UI
 * and from React Native.
 */
export type SqlParam = string | number | null;

export interface Db {
  run(sql: string, params?: SqlParam[]): Promise<{ changes: number; lastInsertRowId: number }>;
  all<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>;
  first<T = Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | null>;
  exec(sql: string): Promise<void>;
  /** Runs `fn` atomically: commits on success, rolls back on any thrown error. */
  transaction<T>(fn: () => Promise<T>): Promise<T>;
}

/**
 * Wraps a raw executor with nested-safe transactions using SAVEPOINTs and a
 * promise queue so that concurrent callers cannot interleave inside a
 * transaction.
 */
export function withTransactions(raw: Omit<Db, 'transaction'>): Db {
  let depth = 0;
  let queue: Promise<unknown> = Promise.resolve();
  let sp = 0;

  const db: Db = {
    ...raw,
    async transaction<T>(fn: () => Promise<T>): Promise<T> {
      if (depth > 0) {
        const name = `sp_${++sp}`;
        await raw.exec(`SAVEPOINT ${name}`);
        depth++;
        try {
          const r = await fn();
          await raw.exec(`RELEASE ${name}`);
          return r;
        } catch (e) {
          await raw.exec(`ROLLBACK TO ${name}`);
          await raw.exec(`RELEASE ${name}`);
          throw e;
        } finally {
          depth--;
        }
      }
      const run = async () => {
        await raw.exec('BEGIN IMMEDIATE');
        depth++;
        try {
          const r = await fn();
          await raw.exec('COMMIT');
          return r;
        } catch (e) {
          await raw.exec('ROLLBACK');
          throw e;
        } finally {
          depth--;
        }
      };
      const p = queue.then(run, run);
      queue = p.catch(() => undefined);
      return p;
    },
  };
  return db;
}
