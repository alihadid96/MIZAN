import { z } from 'zod';
import type { Db } from '../db/types';
import { isValidCurrency } from '../money';
import { isValidDate, nowIso, uuid } from '../util';
import { audit, fail } from './base';
import { createTransaction, type Transaction } from './transactions';

/**
 * Debts are liabilities/receivables, never income or expenses.
 *  - i_owe:      borrowing money -> 'debt_in' (cash in), repaying -> 'debt_out'
 *  - owed_to_me: lending money   -> 'debt_out' (cash out), being repaid -> 'debt_in'
 * `opening_amount` covers debts that existed before they were tracked (no cash movement).
 */
export interface Debt {
  id: string;
  direction: 'i_owe' | 'owed_to_me';
  counterparty: string;
  currency: string;
  opening_amount: number;
  start_date: string;
  due_date: string | null;
  note: string | null;
  closed: number;
  created_at: string;
  updated_at: string;
}

export const DebtInput = z.object({
  direction: z.enum(['i_owe', 'owed_to_me']),
  counterparty: z.string().trim().min(1).max(80),
  currency: z.string().refine(isValidCurrency, 'invalid_currency'),
  openingAmount: z.number().int().min(0).default(0),
  startDate: z.string().refine(isValidDate, 'invalid_date'),
  dueDate: z.string().refine(isValidDate, 'invalid_date').nullish(),
  note: z.string().max(500).nullish(),
});
export type DebtInput = z.input<typeof DebtInput>;

export async function createDebt(
  db: Db,
  input: DebtInput,
  /** Optionally move cash now (e.g. you borrowed 100 into your cash wallet). */
  initialMovement?: { walletId: string; amount: number },
): Promise<Debt> {
  const v = DebtInput.parse(input);
  return db.transaction(async () => {
    const id = uuid();
    const now = nowIso();
    await db.run(
      'INSERT INTO debts (id,direction,counterparty,currency,opening_amount,start_date,due_date,note,closed,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,0,?,?)',
      [id, v.direction, v.counterparty, v.currency, v.openingAmount, v.startDate, v.dueDate ?? null, v.note ?? null, now, now],
    );
    await audit(db, 'create', 'debt', id, null, await getDebt(db, id));
    if (initialMovement) {
      await createTransaction(db, {
        type: v.direction === 'i_owe' ? 'debt_in' : 'debt_out',
        walletId: initialMovement.walletId,
        debtId: id,
        amount: initialMovement.amount,
        date: v.startDate,
      });
    }
    return (await getDebt(db, id))!;
  });
}

export async function updateDebt(db: Db, id: string, input: DebtInput & { closed?: boolean }): Promise<Debt> {
  const v = DebtInput.parse(input);
  return db.transaction(async () => {
    const before = await getDebt(db, id);
    if (!before) fail('debt_not_found');
    const used = (await db.first<{ n: number }>('SELECT COUNT(*) n FROM transactions WHERE debt_id=?', [id]))?.n ?? 0;
    if (used > 0 && (v.currency !== before.currency || v.direction !== before.direction)) fail('debt_locked');
    await db.run(
      'UPDATE debts SET direction=?, counterparty=?, currency=?, opening_amount=?, start_date=?, due_date=?, note=?, closed=?, updated_at=? WHERE id=?',
      [
        v.direction, v.counterparty, v.currency, v.openingAmount, v.startDate, v.dueDate ?? null, v.note ?? null,
        input.closed === undefined ? before.closed : input.closed ? 1 : 0, nowIso(), id,
      ],
    );
    const after = (await getDebt(db, id))!;
    await audit(db, 'update', 'debt', id, before, after);
    return after;
  });
}

export async function deleteDebt(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await getDebt(db, id);
    if (!before) fail('debt_not_found');
    const used = (await db.first<{ n: number }>('SELECT COUNT(*) n FROM transactions WHERE debt_id=?', [id]))?.n ?? 0;
    if (used > 0) fail('debt_has_payments');
    await db.run('DELETE FROM debts WHERE id=?', [id]);
    await audit(db, 'delete', 'debt', id, before, null);
  });
}

export function getDebt(db: Db, id: string): Promise<Debt | null> {
  return db.first<Debt>('SELECT * FROM debts WHERE id=?', [id]);
}

/** Record a repayment (you pay back, or you get paid back). Overpayment is rejected. */
export async function repay(db: Db, debtId: string, walletId: string, amount: number, date: string, note?: string): Promise<Transaction> {
  return db.transaction(async () => {
    const d = await getDebt(db, debtId);
    if (!d) fail('debt_not_found');
    const outstanding = await debtOutstanding(db, d);
    if (amount > outstanding) fail('repayment_exceeds_outstanding', { outstanding });
    const tx = await createTransaction(db, {
      type: d.direction === 'i_owe' ? 'debt_out' : 'debt_in', walletId, debtId, amount, date, note: note ?? null,
    });
    if (amount === outstanding) {
      await db.run('UPDATE debts SET closed=1, updated_at=? WHERE id=?', [nowIso(), debtId]);
      await audit(db, 'update', 'debt', debtId, { closed: 0 }, { closed: 1 });
    }
    return tx;
  });
}

/** Additional borrowing/lending on an existing debt. */
export async function increaseDebt(db: Db, debtId: string, walletId: string, amount: number, date: string, note?: string): Promise<Transaction> {
  const d = await getDebt(db, debtId);
  if (!d) fail('debt_not_found');
  return createTransaction(db, {
    type: d.direction === 'i_owe' ? 'debt_in' : 'debt_out', walletId, debtId, amount, date, note: note ?? null,
  });
}

export async function debtOutstanding(db: Db, d: Debt): Promise<number> {
  const r = await db.first<{ di: number | null; dout: number | null }>(
    `SELECT SUM(CASE WHEN type='debt_in' THEN amount ELSE 0 END) di,
            SUM(CASE WHEN type='debt_out' THEN amount ELSE 0 END) dout
       FROM transactions WHERE debt_id=?`,
    [d.id],
  );
  const di = r?.di ?? 0;
  const dout = r?.dout ?? 0;
  return d.direction === 'i_owe' ? d.opening_amount + di - dout : d.opening_amount + dout - di;
}

export interface DebtWithBalance extends Debt {
  outstanding: number;
}

export async function listDebts(db: Db, includeClosed = false): Promise<DebtWithBalance[]> {
  const ds = await db.all<Debt>(`SELECT * FROM debts ${includeClosed ? '' : 'WHERE closed=0'} ORDER BY due_date IS NULL, due_date, created_at`);
  const out: DebtWithBalance[] = [];
  for (const d of ds) out.push({ ...d, outstanding: await debtOutstanding(db, d) });
  return out;
}
