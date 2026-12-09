import type { Db } from '../db/types';
import { nowIso } from '../util';

/** Domain error with a stable code (translated in the UI). */
export class FinanceError extends Error {
  constructor(public code: string, public detail?: Record<string, unknown>) {
    super(code);
    this.name = 'FinanceError';
  }
}

export function fail(code: string, detail?: Record<string, unknown>): never {
  throw new FinanceError(code, detail);
}

export async function audit(
  db: Db,
  action: 'create' | 'update' | 'delete' | 'restore' | 'system',
  entity: string,
  entityId: string | null,
  before: unknown,
  after: unknown,
): Promise<void> {
  await db.run(
    'INSERT INTO audit_log (at, action, entity, entity_id, before_json, after_json) VALUES (?,?,?,?,?,?)',
    [
      nowIso(),
      action,
      entity,
      entityId,
      before == null ? null : JSON.stringify(before),
      after == null ? null : JSON.stringify(after),
    ],
  );
}

export interface AuditEntry {
  id: number;
  at: string;
  action: string;
  entity: string;
  entity_id: string | null;
  before_json: string | null;
  after_json: string | null;
}

export function listAudit(db: Db, limit = 200, offset = 0): Promise<AuditEntry[]> {
  return db.all<AuditEntry>('SELECT * FROM audit_log ORDER BY id DESC LIMIT ? OFFSET ?', [limit, offset]);
}

/** Keeps the audit log bounded (default: last 20,000 entries). */
export async function pruneAudit(db: Db, keep = 20000): Promise<void> {
  await db.run('DELETE FROM audit_log WHERE id <= (SELECT MAX(id) FROM audit_log) - ?', [keep]);
}
