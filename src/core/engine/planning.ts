/**
 * Monthly financial planning: what is EXPECTED this month (planning data only)
 * vs what ACTUALLY happened (from the ledger). Expected amounts never affect balances.
 */
import { z } from 'zod';
import type { Db } from '../db/types';
import { convert, isValidCurrency } from '../money';
import { daysInMonth, nowIso, uuid } from '../util';
import { audit } from './base';
import { getRate } from './fx';
import { expectedPayments, listIncomeSources } from './incomeSources';
import { periodSummary, type PeriodSummary } from './position';
import { nextOccurrence, type RecurringRule } from './recurring';

export interface FinancialPeriod {
  id: string;
  month: string;
  currency: string;
  income_target: number | null;
  expense_target: number | null;
  savings_target: number | null;
  donation_target: number | null;
  notes: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export const PeriodTargets = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  currency: z.string().refine(isValidCurrency, 'invalid_currency'),
  incomeTarget: z.number().int().min(0).nullish(),
  expenseTarget: z.number().int().min(0).nullish(),
  savingsTarget: z.number().int().min(0).nullish(),
  donationTarget: z.number().int().min(0).nullish(),
  notes: z.string().max(1000).nullish(),
});
export type PeriodTargets = z.input<typeof PeriodTargets>;

export async function savePeriodTargets(db: Db, input: PeriodTargets): Promise<FinancialPeriod> {
  const v = PeriodTargets.parse(input);
  return db.transaction(async () => {
    const before = await getPeriod(db, v.month, v.currency);
    const now = nowIso();
    if (before) {
      await db.run('UPDATE financial_periods SET income_target=?, expense_target=?, savings_target=?, donation_target=?, notes=?, updated_at=? WHERE id=?', [
        v.incomeTarget ?? null, v.expenseTarget ?? null, v.savingsTarget ?? null, v.donationTarget ?? null, v.notes ?? null, now, before.id,
      ]);
    } else {
      await db.run(
        'INSERT INTO financial_periods (id,month,currency,income_target,expense_target,savings_target,donation_target,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [uuid(), v.month, v.currency, v.incomeTarget ?? null, v.expenseTarget ?? null, v.savingsTarget ?? null, v.donationTarget ?? null, v.notes ?? null, now, now],
      );
    }
    const after = (await getPeriod(db, v.month, v.currency))!;
    await audit(db, before ? 'update' : 'create', 'financial_period', after.id, before, after);
    return after;
  });
}

export function getPeriod(db: Db, month: string, currency: string): Promise<FinancialPeriod | null> {
  return db.first<FinancialPeriod>('SELECT * FROM financial_periods WHERE month=? AND currency=?', [month, currency]);
}

export interface PlanItem {
  kind: 'salary' | 'freelance' | 'other_income' | 'bill' | 'recurring_expense' | 'debt';
  name: string;
  date: string | null;
  amount: number; // in its own currency
  currency: string;
  converted: number | null; // in plan currency, null when no rate
  done?: boolean;
}

export interface MonthPlan {
  month: string;
  currency: string;
  expectedIncome: PlanItem[];
  expectedExpenses: PlanItem[];
  debtRepayments: PlanItem[];
  totals: {
    expectedIncome: number;
    expectedExpenses: number;
    debtRepayments: number;
    savingsTarget: number | null;
    donationTarget: number | null;
    plannedNet: number;
  };
  actual: PeriodSummary;
  comparison: {
    income: { expected: number; actual: number; diff: number };
    expenses: { expected: number; actual: number; diff: number };
    savings: { expected: number | null; actual: number; diff: number | null };
    donations: { expected: number | null; actual: number; diff: number | null };
  };
  period: FinancialPeriod | null;
  complete: boolean;
}

export async function monthPlan(db: Db, month: string, currency: string): Promise<MonthPlan> {
  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const last = `${month}-${String(daysInMonth(y, m - 1)).padStart(2, '0')}`;
  let complete = true;
  const conv = async (amount: number, cur: string, date: string) => {
    if (cur === currency) return amount;
    const r = await getRate(db, cur, currency, date);
    if (!r) {
      complete = false;
      return null;
    }
    return convert(amount, cur, currency, r);
  };

  const expectedIncome: PlanItem[] = [];
  for (const s of await listIncomeSources(db, false)) {
    const kind: PlanItem['kind'] = ['employment', 'second_employment'].includes(s.type) ? 'salary' : ['freelance', 'project', 'consulting'].includes(s.type) ? 'freelance' : 'other_income';
    for (const e of await expectedPayments(db, s, month)) {
      expectedIncome.push({ kind, name: s.name, date: e.date, amount: e.amount, currency: e.currency, converted: await conv(e.amount, e.currency, e.date) });
    }
  }
  // Freelance milestones due this month (remaining part only).
  const ms = await db.all<{ name: string; pname: string; amount: number; currency: string; due_date: string; received: number; status: string }>(
    `SELECT m.name, p.name pname, m.amount, p.currency, m.due_date, p.status,
            COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.milestone_id=m.id AND t.currency=p.currency),0) received
       FROM project_payments m JOIN projects p ON p.id=m.project_id
      WHERE m.due_date BETWEEN ? AND ? AND p.status IN ('active','on_hold')`,
    [first, last],
  );
  for (const x of ms) {
    const rem = Math.max(0, x.amount - x.received);
    if (rem > 0) expectedIncome.push({ kind: 'freelance', name: `${x.pname} · ${x.name}`, date: x.due_date, amount: rem, currency: x.currency, converted: await conv(rem, x.currency, x.due_date) });
  }

  // Recurring rules occurring this month (income without a linked source; expenses not yet turned into commitments).
  const rules = await db.all<RecurringRule & { wcur: string }>('SELECT r.*, w.currency wcur FROM recurring_rules r JOIN wallets w ON w.id=r.wallet_id WHERE r.active=1');
  const expectedExpenses: PlanItem[] = [];
  for (const r of rules) {
    if (r.type === 'transfer') continue;
    let d = r.start_date;
    for (let i = 0; i < 400 && d <= last; i++) {
      if (r.end_date && d > r.end_date) break;
      if (d >= first) {
        if (r.type === 'income' && !r.income_source_id) {
          const done = !!(await db.first('SELECT 1 FROM transactions WHERE recurring_rule_id=? AND occurrence_date=?', [r.id, d]));
          expectedIncome.push({ kind: 'other_income', name: r.note || 'Recurring income', date: d, amount: r.amount, currency: r.wcur, converted: await conv(r.amount, r.wcur, d), done });
        } else if (r.type === 'expense') {
          const asCommitment = await db.first('SELECT 1 FROM financial_commitments WHERE recurring_rule_id=? AND occurrence_date=?', [r.id, d]);
          const posted = await db.first('SELECT 1 FROM transactions WHERE recurring_rule_id=? AND occurrence_date=?', [r.id, d]);
          if (!asCommitment) expectedExpenses.push({ kind: 'recurring_expense', name: r.note || 'Recurring expense', date: d, amount: r.amount, currency: r.wcur, converted: await conv(r.amount, r.wcur, d), done: !!posted });
        }
      }
      d = nextOccurrence(r, d);
    }
  }
  const bills = await db.all<{ name: string; amount: number; currency: string; due_date: string; status: string }>(
    "SELECT name, amount, currency, due_date, status FROM financial_commitments WHERE status<>'cancelled' AND due_date BETWEEN ? AND ?",
    [first, last],
  );
  for (const b of bills) expectedExpenses.push({ kind: 'bill', name: b.name, date: b.due_date, amount: b.amount, currency: b.currency, converted: await conv(b.amount, b.currency, b.due_date), done: b.status === 'paid' });

  const debts = await db.all<{ counterparty: string; currency: string; due_date: string; id: string; opening_amount: number }>(
    "SELECT * FROM debts WHERE direction='i_owe' AND closed=0 AND due_date BETWEEN ? AND ?",
    [first, last],
  );
  const debtRepayments: PlanItem[] = [];
  for (const d of debts) {
    const r = await db.first<{ di: number | null; dout: number | null }>(
      "SELECT SUM(CASE WHEN type='debt_in' THEN amount ELSE 0 END) di, SUM(CASE WHEN type='debt_out' THEN amount ELSE 0 END) dout FROM transactions WHERE debt_id=?",
      [d.id],
    );
    const outstanding = d.opening_amount + (r?.di ?? 0) - (r?.dout ?? 0);
    if (outstanding > 0) debtRepayments.push({ kind: 'debt', name: d.counterparty, date: d.due_date, amount: outstanding, currency: d.currency, converted: await conv(outstanding, d.currency, d.due_date) });
  }

  const sum = (xs: PlanItem[]) => xs.reduce((s, x) => s + (x.converted ?? 0), 0);
  const period = await getPeriod(db, month, currency);
  const expIncome = period?.income_target ?? sum(expectedIncome);
  const expExpenses = period?.expense_target ?? sum(expectedExpenses);
  const actual = await periodSummary(db, first, last, currency);
  complete = complete && actual.complete;
  const diff = (a: number, e: number | null) => (e == null ? null : a - e);
  return {
    month,
    currency,
    expectedIncome,
    expectedExpenses,
    debtRepayments,
    totals: {
      expectedIncome: expIncome,
      expectedExpenses: expExpenses,
      debtRepayments: sum(debtRepayments),
      savingsTarget: period?.savings_target ?? null,
      donationTarget: period?.donation_target ?? null,
      plannedNet: expIncome - expExpenses - sum(debtRepayments) - (period?.savings_target ?? 0),
    },
    actual,
    comparison: {
      income: { expected: expIncome, actual: actual.income, diff: actual.income - expIncome },
      expenses: { expected: expExpenses, actual: actual.expenses, diff: actual.expenses - expExpenses },
      savings: { expected: period?.savings_target ?? null, actual: actual.savedNet, diff: diff(actual.savedNet, period?.savings_target ?? null) },
      donations: { expected: period?.donation_target ?? null, actual: actual.donations, diff: diff(actual.donations, period?.donation_target ?? null) },
    },
    period,
    complete,
  };
}
