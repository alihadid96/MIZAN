import { z } from 'zod';
import type { Db } from '../db/types';
import { addTo, isValidCurrency, type CurrencyTotals } from '../money';
import { addDays, addMonths, endOfMonth, nowIso, startOfMonth, startOfWeek, uuid } from '../util';
import { audit, fail } from './base';
import { convertTotals } from './fx';

export interface Budget {
  id: string;
  name: string;
  category_id: string | null; // null = all expenses
  currency: string;
  amount: number;
  period: 'weekly' | 'monthly' | 'yearly';
  rollover: number;
  active: number;
  created_at: string;
  updated_at: string;
}

export const BudgetInput = z.object({
  name: z.string().trim().min(1).max(60),
  categoryId: z.string().nullish(),
  currency: z.string().refine(isValidCurrency, 'invalid_currency'),
  amount: z.number().int().positive(),
  period: z.enum(['weekly', 'monthly', 'yearly']),
  rollover: z.boolean().default(false),
});
export type BudgetInput = z.input<typeof BudgetInput>;

export async function createBudget(db: Db, input: BudgetInput): Promise<Budget> {
  const v = BudgetInput.parse(input);
  return db.transaction(async () => {
    if (v.categoryId) {
      const c = await db.first<{ type: string }>('SELECT type FROM categories WHERE id=?', [v.categoryId]);
      if (!c) fail('category_not_found');
      if (c.type !== 'expense') fail('budget_needs_expense_category');
    }
    const id = uuid();
    const now = nowIso();
    await db.run(
      'INSERT INTO budgets (id,name,category_id,currency,amount,period,rollover,active,created_at,updated_at) VALUES (?,?,?,?,?,?,?,1,?,?)',
      [id, v.name, v.categoryId ?? null, v.currency, v.amount, v.period, v.rollover ? 1 : 0, now, now],
    );
    const b = (await db.first<Budget>('SELECT * FROM budgets WHERE id=?', [id]))!;
    await audit(db, 'create', 'budget', id, null, b);
    return b;
  });
}

export async function updateBudget(db: Db, id: string, input: BudgetInput & { active?: boolean }): Promise<Budget> {
  const v = BudgetInput.parse(input);
  return db.transaction(async () => {
    const before = await db.first<Budget>('SELECT * FROM budgets WHERE id=?', [id]);
    if (!before) fail('budget_not_found');
    await db.run('UPDATE budgets SET name=?, category_id=?, currency=?, amount=?, period=?, rollover=?, active=?, updated_at=? WHERE id=?', [
      v.name, v.categoryId ?? null, v.currency, v.amount, v.period, v.rollover ? 1 : 0,
      input.active === undefined ? before.active : input.active ? 1 : 0, nowIso(), id,
    ]);
    const after = (await db.first<Budget>('SELECT * FROM budgets WHERE id=?', [id]))!;
    await audit(db, 'update', 'budget', id, before, after);
    return after;
  });
}

export async function deleteBudget(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await db.first<Budget>('SELECT * FROM budgets WHERE id=?', [id]);
    if (!before) fail('budget_not_found');
    await db.run('DELETE FROM budgets WHERE id=?', [id]);
    await audit(db, 'delete', 'budget', id, before, null);
  });
}

export function periodRange(period: Budget['period'], date: string, weekStartsOn = 6): { from: string; to: string } {
  if (period === 'weekly') {
    const from = startOfWeek(date, weekStartsOn);
    return { from, to: addDays(from, 6) };
  }
  if (period === 'monthly') return { from: startOfMonth(date), to: endOfMonth(date) };
  return { from: `${date.slice(0, 4)}-01-01`, to: `${date.slice(0, 4)}-12-31` };
}

function previousPeriodDate(period: Budget['period'], from: string): string {
  if (period === 'weekly') return addDays(from, -7);
  if (period === 'monthly') return addMonths(from, -1);
  return `${Number(from.slice(0, 4)) - 1}-01-01`;
}

export interface BudgetStatus {
  budget: Budget;
  from: string;
  to: string;
  limit: number; // includes rollover
  spent: number; // in budget currency, only convertible amounts
  remaining: number;
  /** Spending in currencies with no explicit rate to the budget currency (excluded from `spent`). */
  unconverted: CurrencyTotals;
  ratio: number;
}

async function spentIn(db: Db, b: Budget, from: string, to: string) {
  const rows = await db.all<{ currency: string; date: string; amount: number }>(
    `SELECT t.currency, t.date, t.amount FROM transactions t
      LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.type='expense' AND t.date BETWEEN ? AND ?
        ${b.category_id ? 'AND (t.category_id = ? OR c.parent_id = ?)' : ''}`,
    b.category_id ? [from, to, b.category_id, b.category_id] : [from, to],
  );
  // Convert each currency bucket at the period-end rate.
  const totals: CurrencyTotals = {};
  for (const r of rows) addTo(totals, r.currency, r.amount);
  return convertTotals(db, totals, b.currency, to);
}

export async function budgetStatus(db: Db, b: Budget, date: string, weekStartsOn = 6): Promise<BudgetStatus> {
  const { from, to } = periodRange(b.period, date, weekStartsOn);
  const cur = await spentIn(db, b, from, to);
  let limit = b.amount;
  if (b.rollover) {
    // One period of carry-over (positive or negative), only if the budget already existed then.
    const prevDate = previousPeriodDate(b.period, from);
    const prev = periodRange(b.period, prevDate, weekStartsOn);
    if (b.created_at.slice(0, 10) <= prev.to) {
      const p = await spentIn(db, b, prev.from, prev.to);
      limit += b.amount - p.total;
    }
  }
  return {
    budget: b,
    from,
    to,
    limit,
    spent: cur.total,
    remaining: limit - cur.total,
    unconverted: cur.missing,
    ratio: limit > 0 ? cur.total / limit : 1,
  };
}

export async function listBudgetStatus(db: Db, date: string, weekStartsOn = 6): Promise<BudgetStatus[]> {
  const bs = await db.all<Budget>('SELECT * FROM budgets WHERE active=1 ORDER BY name');
  const out: BudgetStatus[] = [];
  for (const b of bs) out.push(await budgetStatus(db, b, date, weekStartsOn));
  return out;
}
