/**
 * Financial commitments: bills and obligations that are due but NOT yet paid.
 * A commitment is never an expense. Paying it (fully or partially) records real
 * expense transactions linked by commitment_id; status follows the paid total.
 */
import { z } from 'zod';
import type { Db } from '../db/types';
import { isValidCurrency } from '../money';
import { isValidDate, nowIso, uuid } from '../util';
import { audit, fail } from './base';
import { createTransaction, type Transaction } from './transactions';

export interface Commitment {
  id: string;
  name: string;
  category_id: string | null;
  allocation_category_id: string | null;
  amount: number;
  currency: string;
  due_date: string;
  status: 'open' | 'paid' | 'cancelled';
  payee: string | null;
  recurring_rule_id: string | null;
  occurrence_date: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommitmentWithPaid extends Commitment {
  paid: number;
  remaining: number;
  overdue: boolean;
}

export const CommitmentInput = z.object({
  name: z.string().trim().min(1).max(80),
  categoryId: z.string().nullish(),
  allocationCategoryId: z.string().nullish(),
  amount: z.number().int().positive('amount_must_be_positive'),
  currency: z.string().refine(isValidCurrency, 'invalid_currency'),
  dueDate: z.string().refine(isValidDate, 'invalid_date'),
  payee: z.string().trim().max(120).nullish(),
  notes: z.string().max(1000).nullish(),
});
export type CommitmentInput = z.input<typeof CommitmentInput>;

async function checkLinks(db: Db, v: z.infer<typeof CommitmentInput>) {
  if (v.categoryId) {
    const c = await db.first<{ type: string }>('SELECT type FROM categories WHERE id=?', [v.categoryId]);
    if (!c || c.type !== 'expense') fail('category_type_mismatch');
  }
  if (v.allocationCategoryId) {
    const a = await db.first<{ kind: string }>('SELECT kind FROM allocation_categories WHERE id=?', [v.allocationCategoryId]);
    if (!a || a.kind !== 'reserve') fail('not_a_reserve');
  }
}

export async function createCommitment(db: Db, input: CommitmentInput, meta: { recurringRuleId?: string; occurrenceDate?: string } = {}): Promise<Commitment> {
  const v = CommitmentInput.parse(input);
  return db.transaction(async () => {
    await checkLinks(db, v);
    const id = uuid();
    const now = nowIso();
    await db.run(
      `INSERT INTO financial_commitments (id,name,category_id,allocation_category_id,amount,currency,due_date,status,payee,recurring_rule_id,occurrence_date,notes,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,'open',?,?,?,?,?,?)`,
      [id, v.name, v.categoryId ?? null, v.allocationCategoryId ?? null, v.amount, v.currency, v.dueDate, v.payee ?? null,
        meta.recurringRuleId ?? null, meta.occurrenceDate ?? null, v.notes ?? null, now, now],
    );
    const c = (await getCommitment(db, id))!;
    await audit(db, 'create', 'commitment', id, null, c);
    return c;
  });
}

export async function updateCommitment(db: Db, id: string, input: CommitmentInput): Promise<Commitment> {
  const v = CommitmentInput.parse(input);
  return db.transaction(async () => {
    const before = await getCommitment(db, id);
    if (!before) fail('commitment_not_found');
    await checkLinks(db, v);
    const paid = await paidOn(db, id);
    if (v.currency !== before.currency && paid > 0) fail('commitment_currency_locked');
    const status = before.status === 'cancelled' ? 'cancelled' : paid >= v.amount ? 'paid' : 'open';
    await db.run(
      'UPDATE financial_commitments SET name=?, category_id=?, allocation_category_id=?, amount=?, currency=?, due_date=?, payee=?, notes=?, status=?, updated_at=? WHERE id=?',
      [v.name, v.categoryId ?? null, v.allocationCategoryId ?? null, v.amount, v.currency, v.dueDate, v.payee ?? null, v.notes ?? null, status, nowIso(), id],
    );
    const after = (await getCommitment(db, id))!;
    await audit(db, 'update', 'commitment', id, before, after);
    return after;
  });
}

export async function setCommitmentCancelled(db: Db, id: string, cancelled: boolean): Promise<void> {
  await db.transaction(async () => {
    const before = await getCommitment(db, id);
    if (!before) fail('commitment_not_found');
    const paid = await paidOn(db, id);
    const status = cancelled ? 'cancelled' : paid >= before.amount ? 'paid' : 'open';
    await db.run('UPDATE financial_commitments SET status=?, updated_at=? WHERE id=?', [status, nowIso(), id]);
    await audit(db, 'update', 'commitment', id, { status: before.status }, { status });
  });
}

export async function deleteCommitment(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await getCommitment(db, id);
    if (!before) fail('commitment_not_found');
    if ((await paidOn(db, id)) > 0) fail('commitment_has_payments');
    await db.run('DELETE FROM financial_commitments WHERE id=?', [id]);
    await audit(db, 'delete', 'commitment', id, before, null);
  });
}

export function getCommitment(db: Db, id: string): Promise<Commitment | null> {
  return db.first<Commitment>('SELECT * FROM financial_commitments WHERE id=?', [id]);
}

async function paidOn(db: Db, id: string): Promise<number> {
  return (await db.first<{ s: number | null }>("SELECT SUM(amount) s FROM transactions WHERE commitment_id=? AND type='expense'", [id]))?.s ?? 0;
}

/** Pays a commitment (partially allowed). Overpaying is rejected. Creates a real expense. */
export async function payCommitment(
  db: Db,
  id: string,
  walletId: string,
  amount: number,
  date: string,
  opts: { note?: string; reserveCategoryId?: string | null } = {},
): Promise<Transaction> {
  return db.transaction(async () => {
    const c = await getCommitment(db, id);
    if (!c) fail('commitment_not_found');
    if (c.status === 'cancelled') fail('commitment_cancelled');
    const remaining = c.amount - (await paidOn(db, id));
    if (amount > remaining) fail('payment_exceeds_remaining', { remaining });
    return createTransaction(db, {
      type: 'expense', walletId, amount, date, categoryId: c.category_id, commitmentId: id, payee: c.payee,
      reserveCategoryId: opts.reserveCategoryId ?? c.allocation_category_id, note: opts.note ?? c.name,
    });
  });
}

export async function listCommitments(db: Db, f: { status?: Commitment['status'] | 'all'; from?: string; to?: string } = {}, today?: string): Promise<CommitmentWithPaid[]> {
  const w: string[] = [];
  const p: string[] = [];
  if (f.status && f.status !== 'all') { w.push('c.status=?'); p.push(f.status); }
  if (f.from) { w.push('c.due_date>=?'); p.push(f.from); }
  if (f.to) { w.push('c.due_date<=?'); p.push(f.to); }
  const rows = await db.all<Commitment & { paid: number }>(
    `SELECT c.*, COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.commitment_id=c.id AND t.type='expense'),0) paid
       FROM financial_commitments c ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY c.status='open' DESC, c.due_date`,
    p,
  );
  return rows.map((r) => ({ ...r, remaining: r.status === 'cancelled' ? 0 : Math.max(0, r.amount - r.paid), overdue: !!today && r.status === 'open' && r.due_date < today }));
}
