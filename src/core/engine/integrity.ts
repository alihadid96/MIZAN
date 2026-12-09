import type { Db } from '../db/types';

export interface IntegrityReport {
  ok: boolean;
  sqlite: string[];
  foreignKeys: number;
  issues: { code: string; count: number }[];
}

/**
 * Runs SQLite's own integrity checks plus financial invariants that the
 * schema cannot express on its own.
 */
export async function checkIntegrity(db: Db): Promise<IntegrityReport> {
  const sqlite = (await db.all<{ integrity_check: string }>('PRAGMA integrity_check')).map((r) => r.integrity_check);
  const fk = await db.all('PRAGMA foreign_key_check');
  const checks: [string, string][] = [
    ['tx_currency_mismatch', `SELECT COUNT(*) n FROM transactions t JOIN wallets w ON w.id=t.wallet_id WHERE t.currency <> w.currency`],
    ['transfer_to_currency_mismatch', `SELECT COUNT(*) n FROM transactions t JOIN wallets w ON w.id=t.to_wallet_id WHERE t.type='transfer' AND t.to_currency <> w.currency`],
    ['transfer_same_wallet', `SELECT COUNT(*) n FROM transactions WHERE type='transfer' AND wallet_id = to_wallet_id`],
    ['transfer_with_category', `SELECT COUNT(*) n FROM transactions WHERE type='transfer' AND category_id IS NOT NULL`],
    ['category_type_mismatch', `SELECT COUNT(*) n FROM transactions t JOIN categories c ON c.id=t.category_id WHERE t.type IN ('income','expense') AND c.type <> t.type`],
    ['debt_currency_mismatch', `SELECT COUNT(*) n FROM transactions t JOIN debts d ON d.id=t.debt_id WHERE t.currency <> d.currency`],
    ['nonpositive_amount', `SELECT COUNT(*) n FROM transactions WHERE type <> 'adjustment' AND amount <= 0`],
    ['invalid_date', `SELECT COUNT(*) n FROM transactions WHERE date(date) IS NULL OR date(date) <> date`],
    ['duplicate_recurring', `SELECT COUNT(*) n FROM (SELECT recurring_rule_id, occurrence_date FROM transactions WHERE recurring_rule_id IS NOT NULL GROUP BY 1,2 HAVING COUNT(*)>1)`],
  ];
  const issues: { code: string; count: number }[] = [];
  for (const [code, sql] of checks) {
    const n = (await db.first<{ n: number }>(sql))?.n ?? 0;
    if (n > 0) issues.push({ code, count: n });
  }
  const ok = sqlite.length === 1 && sqlite[0] === 'ok' && fk.length === 0 && issues.length === 0;
  return { ok, sqlite, foreignKeys: fk.length, issues };
}
