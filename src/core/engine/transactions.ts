import { z } from 'zod';
import type { Db, SqlParam } from '../db/types';
import { impliedRate } from '../money';
import { isValidDate, nowIso, uuid } from '../util';
import { audit, fail } from './base';
import { getCategory } from './categories';
import { getWallet } from './wallets';

export const TX_TYPES = ['income', 'expense', 'transfer', 'debt_in', 'debt_out', 'adjustment'] as const;
export type TxType = (typeof TX_TYPES)[number];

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
}

const dateStr = z.string().refine(isValidDate, 'invalid_date');
const positive = z.number().int().positive('amount_must_be_positive');

export const TxInput = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('income'),
    walletId: z.string(),
    amount: positive,
    categoryId: z.string().nullish(),
    date: dateStr,
    note: z.string().max(500).nullish(),
  }),
  z.object({
    type: z.literal('expense'),
    walletId: z.string(),
    amount: positive,
    categoryId: z.string().nullish(),
    date: dateStr,
    note: z.string().max(500).nullish(),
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
    note: z.string().max(500).nullish(),
  }),
  z.object({
    type: z.enum(['debt_in', 'debt_out']),
    walletId: z.string(),
    debtId: z.string(),
    amount: positive,
    date: dateStr,
    note: z.string().max(500).nullish(),
  }),
]);
export type TxInput = z.input<typeof TxInput>;

interface Meta {
  recurringRuleId?: string;
  occurrenceDate?: string;
}

async function buildRow(db: Db, input: TxInput) {
  const v = TxInput.parse(input);
  const wallet = await getWallet(db, v.walletId);
  if (!wallet) fail('wallet_not_found');
  const row = {
    type: v.type as TxType,
    wallet_id: wallet.id,
    amount: v.amount,
    currency: wallet.currency,
    to_wallet_id: null as string | null,
    to_amount: null as number | null,
    to_currency: null as string | null,
    category_id: null as string | null,
    debt_id: null as string | null,
    goal_id: null as string | null,
    date: v.date,
    note: v.note?.trim() || null,
  };

  if (v.type === 'income' || v.type === 'expense') {
    if (v.categoryId) {
      const c = await getCategory(db, v.categoryId);
      if (!c) fail('category_not_found');
      if (c.type !== v.type) fail('category_type_mismatch');
      row.category_id = c.id;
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
  return row;
}

export async function createTransaction(db: Db, input: TxInput, meta: Meta = {}): Promise<Transaction> {
  return db.transaction(async () => {
    const row = await buildRow(db, input);
    const id = uuid();
    const now = nowIso();
    await db.run(
      `INSERT INTO transactions (id,type,wallet_id,amount,currency,to_wallet_id,to_amount,to_currency,category_id,debt_id,goal_id,
         recurring_rule_id,occurrence_date,date,note,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id, row.type, row.wallet_id, row.amount, row.currency, row.to_wallet_id, row.to_amount, row.to_currency,
        row.category_id, row.debt_id, row.goal_id, meta.recurringRuleId ?? null, meta.occurrenceDate ?? null,
        row.date, row.note, now, now,
      ],
    );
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
    const row = await buildRow(db, input);
    await db.run(
      `UPDATE transactions SET type=?, wallet_id=?, amount=?, currency=?, to_wallet_id=?, to_amount=?, to_currency=?,
         category_id=?, debt_id=?, goal_id=?, date=?, note=?, updated_at=? WHERE id=?`,
      [
        row.type, row.wallet_id, row.amount, row.currency, row.to_wallet_id, row.to_amount, row.to_currency,
        row.category_id, row.debt_id, row.goal_id, row.date, row.note, nowIso(), id,
      ],
    );
    const after = (await getTransaction(db, id))!;
    await audit(db, 'update', 'transaction', id, before, after);
    return after;
  });
}

export async function deleteTransaction(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await getTransaction(db, id);
    if (!before) fail('transaction_not_found');
    await db.run('DELETE FROM transactions WHERE id=?', [id]);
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
  limit?: number;
  offset?: number;
}

export interface TxRow extends Transaction {
  wallet_name: string;
  to_wallet_name: string | null;
  category_name: string | null;
  category_name_ar: string | null;
  category_color: string | null;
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
  if (f.types?.length) { where.push(`t.type IN (${f.types.map(() => '?').join(',')})`); p.push(...f.types); }
  if (f.search?.trim()) {
    where.push('(t.note LIKE ? OR c.name LIKE ? OR c.name_ar LIKE ?)');
    const s = `%${f.search.trim()}%`;
    p.push(s, s, s);
  }
  p.push(f.limit ?? 500, f.offset ?? 0);
  return db.all<TxRow>(
    `SELECT t.*, w.name AS wallet_name, tw.name AS to_wallet_name, c.name AS category_name, c.name_ar AS category_name_ar,
            c.color AS category_color
       FROM transactions t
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
