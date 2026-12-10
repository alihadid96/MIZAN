import type { Db } from '../db/types';
import { addTo, convert, type CurrencyTotals } from '../money';
import { addDays, addMonths, diffDays, endOfMonth, startOfMonth } from '../util';
import { convertHistorical, convertTotals, getRate, type ConvertedTotal, type DatedAmount } from './fx';
import { financialPosition, upcomingCommitmentTotals } from './position';
import { listDebts } from './debts';
import { upcomingOccurrences } from './recurring';
import { listWallets } from './wallets';

/**
 * Income and expense totals per currency. Only `income`, `expense` and
 * `refund` (negative expense) count: transfers, savings moves, allocations,
 * debt movements and balance adjustments are excluded by construction.
 */
export async function cashFlow(db: Db, from: string, to: string): Promise<{ income: CurrencyTotals; expense: CurrencyTotals; net: CurrencyTotals }> {
  const rows = await db.all<{ type: 'income' | 'expense'; currency: string; total: number }>(
    `SELECT CASE WHEN type='refund' THEN 'expense' ELSE type END type, currency,
            SUM(CASE WHEN type='refund' THEN -amount ELSE amount END) total FROM transactions
      WHERE type IN ('income','expense','refund') AND date BETWEEN ? AND ? GROUP BY 1, currency`,
    [from, to],
  );
  const income: CurrencyTotals = {};
  const expense: CurrencyTotals = {};
  const net: CurrencyTotals = {};
  for (const r of rows) {
    if (r.type === 'income') {
      addTo(income, r.currency, r.total);
      addTo(net, r.currency, r.total);
    } else {
      addTo(expense, r.currency, r.total);
      addTo(net, r.currency, -r.total);
    }
  }
  return { income, expense, net };
}

export interface CashFlowConverted {
  income: ConvertedTotal;
  expense: ConvertedTotal;
  net: number;
  complete: boolean;
}

/** Converted cash flow; each transaction uses the exchange rate of its own date. */
export async function cashFlowIn(db: Db, from: string, to: string, currency: string): Promise<CashFlowConverted> {
  const q = (types: string) =>
    db.all<DatedAmount>(
      `SELECT currency, date, CASE WHEN type='refund' THEN -amount ELSE amount END amount, rate_to_base, base_currency
         FROM transactions WHERE type IN (${types}) AND date BETWEEN ? AND ?`,
      [from, to],
    );
  const income = await convertHistorical(db, await q("'income'"), currency);
  const expense = await convertHistorical(db, await q("'expense','refund'"), currency);
  return { income, expense, net: income.total - expense.total, complete: income.complete && expense.complete };
}

export interface CategoryBreakdown {
  category_id: string | null;
  name: string | null;
  name_ar: string | null;
  color: string | null;
  totals: CurrencyTotals;
}

export async function byCategory(db: Db, type: 'income' | 'expense', from: string, to: string): Promise<CategoryBreakdown[]> {
  const rows = await db.all<{ category_id: string | null; name: string | null; name_ar: string | null; color: string | null; currency: string; total: number }>(
    `SELECT COALESCE(c.parent_id, t.category_id) AS category_id, COALESCE(p.name, c.name) AS name, COALESCE(p.name_ar, c.name_ar) AS name_ar,
            COALESCE(p.color, c.color) AS color, t.currency, SUM(CASE WHEN t.type='refund' THEN -t.amount ELSE t.amount END) AS total
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       LEFT JOIN categories p ON p.id = c.parent_id
      WHERE (t.type = ? OR (? = 'expense' AND t.type = 'refund')) AND t.date BETWEEN ? AND ?
      GROUP BY 1, t.currency`,
    [type, type, from, to],
  );
  const map = new Map<string, CategoryBreakdown>();
  for (const r of rows) {
    const key = r.category_id ?? '__none__';
    if (!map.has(key)) map.set(key, { category_id: r.category_id, name: r.name, name_ar: r.name_ar, color: r.color, totals: {} });
    addTo(map.get(key)!.totals, r.currency, r.total);
  }
  return [...map.values()];
}

/** Category breakdown converted to one currency (amounts lacking a rate are reported, not merged). */
/** Category breakdown converted at historical (transaction-date) rates; amounts lacking a rate are reported, not merged. */
export async function byCategoryIn(db: Db, type: 'income' | 'expense', from: string, to: string, currency: string) {
  const list = await byCategory(db, type, from, to);
  const rows = await db.all<DatedAmount & { key: string | null }>(
    `SELECT COALESCE(c.parent_id, t.category_id) key, t.currency, t.date, CASE WHEN t.type='refund' THEN -t.amount ELSE t.amount END amount,
            t.rate_to_base, t.base_currency
       FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
      WHERE (t.type = ? OR (? = 'expense' AND t.type = 'refund')) AND t.date BETWEEN ? AND ?`,
    [type, type, from, to],
  );
  const out: (CategoryBreakdown & { converted: ConvertedTotal })[] = [];
  for (const c of list) {
    const mine = rows.filter((r) => (r.key ?? null) === (c.category_id ?? null));
    out.push({ ...c, converted: await convertHistorical(db, mine, currency) });
  }
  return out.sort((a, b) => b.converted.total - a.converted.total);
}

export interface MonthPoint {
  month: string; // YYYY-MM
  income: number;
  expense: number;
  net: number;
  complete: boolean;
}

export async function monthlySeries(db: Db, endDate: string, months: number, currency: string): Promise<MonthPoint[]> {
  const out: MonthPoint[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = addMonths(startOfMonth(endDate), -i);
    const cf = await cashFlowIn(db, startOfMonth(d), endOfMonth(d), currency);
    out.push({ month: d.slice(0, 7), income: cf.income.total, expense: cf.expense.total, net: cf.net, complete: cf.complete });
  }
  return out;
}

export interface NetWorth {
  currency: string;
  date: string;
  assets: number;
  receivables: number;
  liabilities: number;
  netWorth: number;
  /** Per-currency raw totals (always exact, never merged). */
  byCurrency: { assets: CurrencyTotals; receivables: CurrencyTotals; liabilities: CurrencyTotals };
  /** Currencies without an explicit rate to `currency`; excluded from converted figures. */
  missingRates: string[];
}

export async function netWorth(db: Db, currency: string, date: string): Promise<NetWorth> {
  const assets: CurrencyTotals = {};
  const receivables: CurrencyTotals = {};
  const liabilities: CurrencyTotals = {};
  for (const w of await listWallets(db, { includeArchived: true, asOf: date })) {
    if (!w.include_in_net_worth) continue;
    addTo(assets, w.currency, w.balance);
  }
  for (const d of await listDebts(db, true)) {
    if (d.outstanding === 0) continue;
    addTo(d.direction === 'owed_to_me' ? receivables : liabilities, d.currency, d.outstanding);
  }
  const a = await convertTotals(db, assets, currency, date);
  const r = await convertTotals(db, receivables, currency, date);
  const l = await convertTotals(db, liabilities, currency, date);
  const missing = new Set([...Object.keys(a.missing), ...Object.keys(r.missing), ...Object.keys(l.missing)]);
  return {
    currency,
    date,
    assets: a.total,
    receivables: r.total,
    liabilities: l.total,
    netWorth: a.total + r.total - l.total,
    byCurrency: { assets, receivables, liabilities },
    missingRates: [...missing],
  };
}

export interface DailyLimitStatus {
  limit: number;
  currency: string;
  spentToday: number;
  remainingToday: number;
  unconverted: CurrencyTotals;
}

export async function dailyLimitStatus(db: Db, limit: number, currency: string, date: string): Promise<DailyLimitStatus> {
  const cf = await cashFlow(db, date, date);
  const conv = await convertTotals(db, cf.expense, currency, date);
  return { limit, currency, spentToday: conv.total, remainingToday: limit - conv.total, unconverted: conv.missing };
}

/**
 * "Safe to spend per day" for the rest of the month, from REAL money only:
 *   (available balance − open commitments due this month not covered by reserves
 *    − recurring expenses still to come this month) / days left.
 * Expected (unreceived) income is never counted.
 */
export async function safeDailySpend(db: Db, date: string, currency: string): Promise<{ perDay: number; daysLeft: number; complete: boolean }> {
  const to = endOfMonth(date);
  const pos = await financialPosition(db, currency, date);
  let complete = pos.missingRates.length === 0;
  const due = await convertTotals(db, await upcomingCommitmentTotals(db, to, true), currency, date);
  complete = complete && due.complete;
  let upcoming = 0;
  for (const o of await upcomingOccurrences(db, to)) {
    if (o.date <= date || o.rule.type !== 'expense') continue;
    // Non-auto expense rules become commitments when due; counted here until then.
    const w = await db.first<{ currency: string }>('SELECT currency FROM wallets WHERE id=?', [o.rule.wallet_id]);
    if (!w) continue;
    const rate = await getRate(db, w.currency, currency, date);
    if (rate == null) {
      complete = false;
      continue;
    }
    upcoming += convert(o.rule.amount, w.currency, currency, rate);
  }
  const daysLeft = diffDays(date, to) + 1;
  const pool = pos.available - due.total - upcoming;
  return { perDay: Math.max(0, Math.floor(pool / daysLeft)), daysLeft, complete };
}

export interface ForecastPoint {
  date: string;
  balance: number;
}

/**
 * Projects total liquid balance (wallets in net worth) for `days` days:
 * current balance + scheduled recurring items + average daily non-recurring
 * net flow over the last `lookbackDays`. Amounts in currencies without a rate
 * are excluded and reported via `complete=false`.
 */
export async function forecast(
  db: Db,
  date: string,
  currency: string,
  days = 90,
  lookbackDays = 90,
): Promise<{ points: ForecastPoint[]; avgDailyNet: number; complete: boolean }> {
  const nw = await netWorth(db, currency, date);
  let complete = nw.missingRates.length === 0;
  const from = addDays(date, -lookbackDays + 1);
  const rows = await db.all<{ type: string; currency: string; total: number }>(
    `SELECT type, currency, SUM(amount) total FROM transactions
      WHERE type IN ('income','expense') AND recurring_rule_id IS NULL AND date BETWEEN ? AND ?
      GROUP BY type, currency`,
    [from, date],
  );
  const inc: CurrencyTotals = {};
  const exp: CurrencyTotals = {};
  for (const r of rows) addTo(r.type === 'income' ? inc : exp, r.currency, r.total);
  const ci = await convertTotals(db, inc, currency, date);
  const ce = await convertTotals(db, exp, currency, date);
  complete = complete && ci.complete && ce.complete;
  const avgDailyNet = (ci.total - ce.total) / lookbackDays;

  const end = addDays(date, days);
  const scheduled = new Map<string, number>();
  for (const o of await upcomingOccurrences(db, end)) {
    if (o.date <= date || o.rule.type === 'transfer') continue;
    const w = await db.first<{ currency: string }>('SELECT currency FROM wallets WHERE id=?', [o.rule.wallet_id]);
    if (!w) continue;
    const rate = await getRate(db, w.currency, currency, date);
    if (rate == null) {
      complete = false;
      continue;
    }
    const v = convert(o.rule.amount, w.currency, currency, rate);
    scheduled.set(o.date, (scheduled.get(o.date) ?? 0) + (o.rule.type === 'income' ? v : -v));
  }

  // Open commitments (bills not yet paid) reduce the projection on their due date (overdue ones tomorrow).
  const open = await db.all<{ currency: string; due_date: string; remaining: number }>(
    `SELECT c.currency, c.due_date, c.amount - COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.commitment_id=c.id AND t.type='expense'),0) remaining
       FROM financial_commitments c WHERE c.status='open' AND c.due_date <= ?`,
    [end],
  );
  for (const c of open) {
    if (c.remaining <= 0) continue;
    const rate = await getRate(db, c.currency, currency, date);
    if (rate == null) {
      complete = false;
      continue;
    }
    const d = c.due_date > date ? c.due_date : addDays(date, 1);
    scheduled.set(d, (scheduled.get(d) ?? 0) - convert(c.remaining, c.currency, currency, rate));
  }

  const points: ForecastPoint[] = [];
  let bal = nw.assets;
  let drift = 0;
  for (let i = 1; i <= days; i++) {
    const d = addDays(date, i);
    drift += avgDailyNet;
    bal += scheduled.get(d) ?? 0;
    points.push({ date: d, balance: Math.round(bal + drift) });
  }
  return { points, avgDailyNet: Math.round(avgDailyNet), complete };
}
