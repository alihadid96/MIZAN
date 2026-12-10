import { z } from 'zod';
import type { Db, SqlParam } from '../db/types';
import { impliedRate } from '../money';
import { isValidDate, nowIso, uuid } from '../util';
import { audit, fail } from './base';
import { getCategory } from './categories';
import { getRate } from './fx';
import { getWallet } from './wallets';

export const TX_TYPES = ['income', 'expense', 'refund', 'transfer', 'debt_in', 'debt_out', 'adjustment'] as const;
export type TxType = (typeof TX_TYPES)[number];
export const DONATION_TYPES = ['charity', 'family', 'emergency', 'religious', 'general', 'other'] as const;
export type DonationType = (typeof DONATION_TYPES)[number];

export interface Transaction {
  id: string;
  type: TxType;
  wallet_id: string;
  amount: number;
  currency: string;
  to_wallet_id: string | null;
  to_amount: number | null;
  to_currency: string | null;
  category_id: string | null;
  debt_id: string | null;
  goal_id: string | null;
  recurring_rule_id: string | null;
  occurrence_date: string | null;
  date: string;
  note: string | null;
  created_at: string;
  updated_at: string;
  income_source_id: string | null;
  project_id: string | null;
  milestone_id: string | null;
  commitment_id: string | null;
  reserve_category_id: string | null;
  refund_of: string | null;
  payee: string | null;
  donation_type: DonationType | null;
  essential: number | null;
  payment_method: string | null;
  /** Snapshot of the rate to the base currency on the transaction date (if one existed). */
  rate_to_base: string | null;
  base_currency: string | null;
}

const dateStr = z.string().refine(isValidDate, 'invalid_date');
const positive = z.number().int().positive('amount_must_be_positive');
const note = z.string().max(500).nullish();
const payee = z.string().trim().max(120).nullish();

export const TxInput = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('income'),
    walletId: z.string(),
    amount: positive,
    categoryId: z.string().nullish(),
    date: dateStr,
    note,
    /** Payer (employer / client). */
    payee,
    incomeSourceId: z.string().nullish(),
    projectId: z.string().nullish(),
    milestoneId: z.string().nullish(),
  }),
  z.object({
    type: z.literal('expense'),
    walletId: z.string(),
    amount: positive,
    categoryId: z.string().nullish(),
    date: dateStr,
    note,
    /** Merchant or recipient. */
    payee,
    essential: z.boolean().nullish(),
    incomeSourceId: z.string().nullish(),
    /** Pays out of money earmarked in this allocation category (reduces the reserve). */
    reserveCategoryId: z.string().nullish(),
    commitmentId: z.string().nullish(),
    donationType: z.enum(DONATION_TYPES).nullish(),
    paymentMethod: z.string().max(40).nullish(),
  }),
  z.object({
    /** Money returned for an earlier expense: reduces expenses, is never income. */
    type: z.literal('refund'),
    walletId: z.string(),
    amount: positive,
    categoryId: z.string().nullish(),
    refundOf: z.string().nullish(),
    date: dateStr,
    note,
    payee,
  }),
  z.object({
    type: z.literal('transfer'),
    walletId: z.string(),
    toWalletId: z.string(),
    amount: positive,
    /** Required when the two wallets have different currencies. */
    toAmount: positive.nullish(),
    goalId: z.string().nullish(),
    date: dateStr,
    note,
  }),
  z.object({
    type: z.enum(['debt_in', 'debt_out']),
    walletId: z.string(),
    debtId: z.string(),
    amount: positive,
    date: dateStr,
    note,
  }),
]);
export type TxInput = z.input<typeof TxInput>;

interface Meta {
  recurringRuleId?: string;
  occurrenceDate?: string;
}

type Row = Omit<Transaction, 'id' | 'created_at' | 'updated_at' | 'recurring_rule_id' | 'occurrence_date'>;

async function buildRow(db: Db, input: TxInput): Promise<Row> {
  const v = TxInput.parse(input);
  const wallet = await getWallet(db, v.walletId);
  if (!wallet) fail('wallet_not_found');
  const row: Row = {
    type: v.type as TxType,
    wallet_id: wallet.id,
    amount: v.amount,
    currency: wallet.currency,
    to_wallet_id: null,
    to_amount: null,
    to_currency: null,
    category_id: null,
    debt_id: null,
    goal_id: null,
    date: v.date,
    note: v.note?.trim() || null,
    income_source_id: null,
    project_id: null,
    milestone_id: null,
    commitment_id: null,
    reserve_category_id: null,
    refund_of: null,
    payee: null,
    donation_type: null,
    essential: null,
    payment_method: null,
    rate_to_base: null,
    base_currency: null,
  };

  if (v.type === 'income' || v.type === 'expense' || v.type === 'refund') {
    row.payee = v.payee?.trim() || null;
    if (v.categoryId) {
      const c = await getCategory(db, v.categoryId);
      if (!c) fail('category_not_found');
      const expected = v.type === 'income' ? 'income' : 'expense';
      if (c.type !== expected) fail('category_type_mismatch');
      row.category_id = c.id;
    }
  }

  if (v.type === 'income') {
    if (v.incomeSourceId) {
      const src = await db.first<{ id: string }>('SELECT id FROM income_sources WHERE id=?', [v.incomeSourceId]);
      if (!src) fail('income_source_not_found');
      row.income_source_id = src.id;
    }
    if (v.projectId) {
      const p = await db.first<{ id: string; source_id: string }>('SELECT id, source_id FROM projects WHERE id=?', [v.projectId]);
      if (!p) fail('project_not_found');
      if (row.income_source_id && row.income_source_id !== p.source_id) fail('project_source_mismatch');
      row.income_source_id = p.source_id;
      row.project_id = p.id;
    }
    if (v.milestoneId) {
      const m = await db.first<{ project_id: string }>('SELECT project_id FROM project_payments WHERE id=?', [v.milestoneId]);
      if (!m) fail('milestone_not_found');
      if (row.project_id && m.project_id !== row.project_id) fail('milestone_project_mismatch');
      const p = (await db.first<{ source_id: string }>('SELECT source_id FROM projects WHERE id=?', [m.project_id]))!;
      row.project_id = m.project_id;
      row.income_source_id = p.source_id;
      row.milestone_id = v.milestoneId;
    }
  } else if (v.type === 'expense') {
    row.essential = v.essential == null ? null : v.essential ? 1 : 0;
    row.payment_method = v.paymentMethod?.trim() || null;
    if (v.incomeSourceId) {
      if (!(await db.first('SELECT 1 FROM income_sources WHERE id=?', [v.incomeSourceId]))) fail('income_source_not_found');
      row.income_source_id = v.incomeSourceId;
    }
    if (v.reserveCategoryId) {
      const a = await db.first<{ kind: string }>('SELECT kind FROM allocation_categories WHERE id=?', [v.reserveCategoryId]);
      if (!a) fail('allocation_category_not_found');
      if (a.kind !== 'reserve') fail('not_a_reserve');
      row.reserve_category_id = v.reserveCategoryId;
    }
    if (v.commitmentId) {
      const c = await db.first<{ currency: string; status: string; allocation_category_id: string | null }>(
        'SELECT currency, status, allocation_category_id FROM financial_commitments WHERE id=?',
        [v.commitmentId],
      );
      if (!c) fail('commitment_not_found');
      if (c.currency !== wallet.currency) fail('commitment_currency_mismatch');
      if (c.status === 'cancelled') fail('commitment_cancelled');
      row.commitment_id = v.commitmentId;
      if (!row.reserve_category_id && c.allocation_category_id) row.reserve_category_id = c.allocation_category_id;
    }
    if (v.donationType) row.donation_type = v.donationType;
  } else if (v.type === 'refund') {
    if (v.refundOf) {
      const o = await db.first<{ type: string; currency: string; category_id: string | null }>(
        'SELECT type, currency, category_id FROM transactions WHERE id=?',
        [v.refundOf],
      );
      if (!o || o.type !== 'expense') fail('refund_target_invalid');
      if (o.currency !== wallet.currency) fail('refund_currency_mismatch');
      row.refund_of = v.refundOf;
      if (!row.category_id) row.category_id = o.category_id;
    }
  } else if (v.type === 'transfer') {
    if (v.toWalletId === v.walletId) fail('transfer_same_wallet');
    const to = await getWallet(db, v.toWalletId);
    if (!to) fail('wallet_not_found');
    row.to_wallet_id = to.id;
    row.to_currency = to.currency;
    if (to.currency === wallet.currency) {
      if (v.toAmount != null && v.toAmount !== v.amount) fail('transfer_amount_mismatch');
      row.to_amount = v.amount;
    } else {
      // Cross-currency: never assume a rate — the received amount must be explicit.
      if (v.toAmount == null) fail('transfer_needs_received_amount');
      row.to_amount = v.toAmount;
    }
    if (v.goalId) {
      const g = await db.first<{ wallet_id: string }>('SELECT wallet_id FROM savings_goals WHERE id=?', [v.goalId]);
      if (!g) fail('goal_not_found');
      if (g.wallet_id !== to.id && g.wallet_id !== wallet.id) fail('goal_wallet_mismatch');
      row.goal_id = v.goalId;
    }
  } else {
    const d = await db.first<{ currency: string; closed: number }>('SELECT currency, closed FROM debts WHERE id=?', [v.debtId]);
    if (!d) fail('debt_not_found');
    if (d.currency !== wallet.currency) fail('debt_currency_mismatch');
    row.debt_id = v.debtId;
  }

  // Historical exchange-rate snapshot (rule: every transaction keeps its original currency + rate).
  const base = (await db.first<{ value: string }>("SELECT value FROM settings WHERE key='baseCurrency'"))?.value;
  const baseCur = base ? (JSON.parse(base) as string) : null;
  if (baseCur) {
    row.base_currency = baseCur;
    row.rate_to_base = await getRate(db, row.currency, baseCur, row.date);
  }
  return row;
}

const COLS = [
  'type', 'wallet_id', 'amount', 'currency', 'to_wallet_id', 'to_amount', 'to_currency', 'category_id', 'debt_id', 'goal_id',
  'date', 'note', 'income_source_id', 'project_id', 'milestone_id', 'commitment_id', 'reserve_category_id', 'refund_of', 'payee',
  'donation_type', 'essential', 'payment_method', 'rate_to_base', 'base_currency',
] as const;

async function syncCommitmentStatus(db: Db, commitmentId: string | null) {
  if (!commitmentId) return;
  const c = await db.first<{ amount: number; status: string }>('SELECT amount, status FROM financial_commitments WHERE id=?', [commitmentId]);
  if (!c || c.status === 'cancelled') return;
  const paid = (await db.first<{ s: number | null }>("SELECT SUM(amount) s FROM transactions WHERE commitment_id=? AND type='expense'", [commitmentId]))?.s ?? 0;
  const status = paid >= c.amount ? 'paid' : 'open';
  if (status !== c.status) await db.run('UPDATE financial_commitments SET status=?, updated_at=? WHERE id=?', [status, nowIso(), commitmentId]);
}

export async function createTransaction(db: Db, input: TxInput, meta: Meta = {}): Promise<Transaction> {
  return db.transaction(async () => {
    const row = await buildRow(db, input);
    const id = uuid();
    const now = nowIso();
    await db.run(
      `INSERT INTO transactions (id, ${COLS.join(',')}, recurring_rule_id, occurrence_date, created_at, updated_at)
       VALUES (${Array(COLS.length + 5).fill('?').join(',')})`,
      [id, ...COLS.map((c) => row[c] as SqlParam), meta.recurringRuleId ?? null, meta.occurrenceDate ?? null, now, now],
    );
    await syncCommitmentStatus(db, row.commitment_id);
    const tx = (await getTransaction(db, id))!;
    await audit(db, 'create', 'transaction', id, null, tx);
    return tx;
  });
}

export async function updateTransaction(db: Db, id: string, input: TxInput): Promise<Transaction> {
  return db.transaction(async () => {
    const before = await getTransaction(db, id);
    if (!before) fail('transaction_not_found');
    if (before.type === 'adjustment') fail('adjustment_immutable');
    const linkedAlloc = await db.first('SELECT 1 FROM allocations WHERE transfer_tx_id=?', [id]);
    if (linkedAlloc) fail('edit_via_allocation');
    const row = await buildRow(db, input);
    if (before.type === 'income' && row.type !== 'income' && (await db.first('SELECT 1 FROM allocations WHERE income_tx_id=?', [id]))) {
      fail('income_has_allocations');
    }
    if (before.type === 'income' && row.type === 'income') {
      const allocated = await allocatedFromIncome(db, id);
      if (allocated > row.amount) fail('allocations_exceed_income', { allocated });
    }
    await db.run(`UPDATE transactions SET ${COLS.map((c) => `${c}=?`).join(', ')}, updated_at=? WHERE id=?`, [
      ...COLS.map((c) => row[c] as SqlParam), nowIso(), id,
    ]);
    await syncCommitmentStatus(db, before.commitment_id);
    if (row.commitment_id !== before.commitment_id) await syncCommitmentStatus(db, row.commitment_id);
    const after = (await getTransaction(db, id))!;
    await audit(db, 'update', 'transaction', id, before, after);
    return after;
  });
}

/** Sum of allocations made from an income transaction (releases excluded — they return reserved money, not income). */
export async function allocatedFromIncome(db: Db, incomeTxId: string): Promise<number> {
  return (await db.first<{ s: number | null }>("SELECT SUM(amount) s FROM allocations WHERE income_tx_id=? AND kind IN ('transfer','reserve')", [incomeTxId]))?.s ?? 0;
}

export async function deleteTransaction(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await getTransaction(db, id);
    if (!before) fail('transaction_not_found');
    if (await db.first('SELECT 1 FROM allocations WHERE transfer_tx_id=?', [id])) fail('edit_via_allocation');
    // Allocations of a deleted income lose their link but stay (the reserved/saved money still exists).
    await db.run('DELETE FROM transactions WHERE id=?', [id]);
    await syncCommitmentStatus(db, before.commitment_id);
    await audit(db, 'delete', 'transaction', id, before, null);
  });
}

export function getTransaction(db: Db, id: string): Promise<Transaction | null> {
  return db.first<Transaction>('SELECT * FROM transactions WHERE id=?', [id]);
}

export interface TxFilter {
  from?: string;
  to?: string;
  walletId?: string;
  categoryId?: string;
  types?: TxType[];
  search?: string;
  debtId?: string;
  goalId?: string;
  incomeSourceId?: string;
  projectId?: string;
  donationsOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface TxRow extends Transaction {
  wallet_name: string;
  to_wallet_name: string | null;
  category_name: string | null;
  category_name_ar: string | null;
  category_color: string | null;
  source_name: string | null;
}

export async function listTransactions(db: Db, f: TxFilter = {}): Promise<TxRow[]> {
  const where: string[] = [];
  const p: SqlParam[] = [];
  if (f.from) { where.push('t.date >= ?'); p.push(f.from); }
  if (f.to) { where.push('t.date <= ?'); p.push(f.to); }
  if (f.walletId) { where.push('(t.wallet_id = ? OR t.to_wallet_id = ?)'); p.push(f.walletId, f.walletId); }
  if (f.categoryId) { where.push('t.category_id = ?'); p.push(f.categoryId); }
  if (f.debtId) { where.push('t.debt_id = ?'); p.push(f.debtId); }
  if (f.goalId) { where.push('t.goal_id = ?'); p.push(f.goalId); }
  if (f.incomeSourceId) { where.push('t.income_source_id = ?'); p.push(f.incomeSourceId); }
  if (f.projectId) { where.push('t.project_id = ?'); p.push(f.projectId); }
  if (f.donationsOnly) where.push("t.type = 'expense' AND (t.donation_type IS NOT NULL OR c.is_donation = 1)");
  if (f.types?.length) { where.push(`t.type IN (${f.types.map(() => '?').join(',')})`); p.push(...f.types); }
  if (f.search?.trim()) {
    where.push('(t.note LIKE ? OR t.payee LIKE ? OR c.name LIKE ? OR c.name_ar LIKE ?)');
    const s = `%${f.search.trim()}%`;
    p.push(s, s, s, s);
  }
  p.push(f.limit ?? 500, f.offset ?? 0);
  return db.all<TxRow>(
    `SELECT t.*, w.name AS wallet_name, tw.name AS to_wallet_name, c.name AS category_name, c.name_ar AS category_name_ar,
            c.color AS category_color, s.name AS source_name
       FROM transactions t
       LEFT JOIN income_sources s ON s.id = t.income_source_id
       JOIN wallets w ON w.id = t.wallet_id
       LEFT JOIN wallets tw ON tw.id = t.to_wallet_id
       LEFT JOIN categories c ON c.id = t.category_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY t.date DESC, t.created_at DESC
       LIMIT ? OFFSET ?`,
    p,
  );
}

/** Effective rate of a cross-currency transfer, for display. */
export function transferRate(t: Transaction): string | null {
  if (t.type !== 'transfer' || t.to_amount == null || !t.to_currency || t.to_currency === t.currency) return null;
  return impliedRate(t.amount, t.currency, t.to_amount, t.to_currency);
}
