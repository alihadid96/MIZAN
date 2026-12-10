/**
 * Financial balance engine. Every figure is derived from account balances and
 * the transaction ledger — never "income minus expenses".
 *
 *  A. Income            Σ actual income transactions (expected income never counts)
 *  B. Expenses          Σ expense − Σ refund  (transfers, savings moves, debts, adjustments excluded)
 *  C. Savings           Σ balances of savings wallets
 *  D. Donations         Σ donation expenses (already inside B — never subtracted twice)
 *  E. Reserved          Σ open reserves (allocations − releases − spending from them)
 *  F. Available         Σ spending-wallet balances − E
 *  G. Net cash flow     A − B
 *  H. Total assets      cash & bank + savings (+ money owed to me, shown separately)
 *  I. Net worth         H + receivables − liabilities
 */
import type { Db } from '../db/types';
import { addTo, type CurrencyTotals } from '../money';
import { addDays } from '../util';
import { reserveBalances, reservedByCurrency } from './allocations';
import { listDebts } from './debts';
import { convertHistorical, convertTotals, type ConvertedTotal, type DatedAmount } from './fx';
import { listWallets } from './wallets';

export interface Position {
  currency: string;
  date: string;
  cashBank: number;
  savings: number;
  totalAssets: number;
  reserved: number;
  available: number;
  receivables: number;
  liabilities: number;
  netWorth: number;
  raw: {
    cashBank: CurrencyTotals;
    savings: CurrencyTotals;
    reserved: CurrencyTotals;
    available: CurrencyTotals;
    receivables: CurrencyTotals;
    liabilities: CurrencyTotals;
  };
  missingRates: string[];
}

export async function financialPosition(db: Db, currency: string, date: string): Promise<Position> {
  const cashBank: CurrencyTotals = {};
  const savings: CurrencyTotals = {};
  for (const w of await listWallets(db, { includeArchived: true, asOf: date })) {
    if (!w.include_in_net_worth) continue;
    addTo(w.kind === 'savings' ? savings : cashBank, w.currency, w.balance);
  }
  const reserved = await reservedByCurrency(db, date);
  const available: CurrencyTotals = {};
  for (const cur of new Set([...Object.keys(cashBank), ...Object.keys(reserved)])) {
    available[cur] = (cashBank[cur] ?? 0) - (reserved[cur] ?? 0);
  }
  const receivables: CurrencyTotals = {};
  const liabilities: CurrencyTotals = {};
  for (const d of await listDebts(db, true)) {
    if (d.outstanding === 0) continue;
    addTo(d.direction === 'owed_to_me' ? receivables : liabilities, d.currency, d.outstanding);
  }
  const conv = async (t: CurrencyTotals) => convertTotals(db, t, currency, date);
  const [c, s, r, a, rc, l] = await Promise.all([conv(cashBank), conv(savings), conv(reserved), conv(available), conv(receivables), conv(liabilities)]);
  const missing = new Set([c, s, r, a, rc, l].flatMap((x) => Object.keys(x.missing)));
  return {
    currency,
    date,
    cashBank: c.total,
    savings: s.total,
    totalAssets: c.total + s.total,
    reserved: r.total,
    available: a.total,
    receivables: rc.total,
    liabilities: l.total,
    netWorth: c.total + s.total + rc.total - l.total,
    raw: { cashBank, savings, reserved, available, receivables, liabilities },
    missingRates: [...missing],
  };
}

type Row = DatedAmount & { type: string };

async function rows(db: Db, sql: string, p: (string | number)[]): Promise<Row[]> {
  return db.all<Row>(sql, p);
}

export interface PeriodSummary {
  from: string;
  to: string;
  currency: string;
  income: number;
  expenses: number;
  /** Subset of expenses. */
  donations: number;
  essentialExpenses: number;
  /** Net money moved into savings wallets (deposits − withdrawals, incl. income/expenses booked directly on savings wallets). */
  savedNet: number;
  /** Net new reserves made in the period (reserves − releases). */
  reservedNet: number;
  /** Income received in the period that has not been allocated yet. */
  unallocatedIncome: number;
  netCashFlow: number;
  savingsRate: number | null;
  complete: boolean;
  missing: string[];
}

export async function periodSummary(db: Db, from: string, to: string, currency: string): Promise<PeriodSummary> {
  const inc = await rows(db, "SELECT type, currency, date, amount, rate_to_base, base_currency FROM transactions WHERE type='income' AND date BETWEEN ? AND ?", [from, to]);
  const exp = await rows(
    db,
    `SELECT t.type, t.currency, t.date, CASE WHEN t.type='refund' THEN -t.amount ELSE t.amount END amount, t.rate_to_base, t.base_currency
       FROM transactions t WHERE t.type IN ('expense','refund') AND t.date BETWEEN ? AND ?`,
    [from, to],
  );
  const don = await rows(
    db,
    `SELECT t.type, t.currency, t.date, t.amount, t.rate_to_base, t.base_currency FROM transactions t LEFT JOIN categories c ON c.id=t.category_id
      WHERE t.type='expense' AND (t.donation_type IS NOT NULL OR c.is_donation=1) AND t.date BETWEEN ? AND ?`,
    [from, to],
  );
  const ess = await rows(
    db,
    `SELECT t.type, t.currency, t.date, t.amount, t.rate_to_base, t.base_currency FROM transactions t LEFT JOIN categories c ON c.id=t.category_id
      WHERE t.type='expense' AND COALESCE(t.essential, c.essential, 0)=1 AND t.date BETWEEN ? AND ?`,
    [from, to],
  );
  // Flows into / out of savings wallets (savings↔savings transfers excluded: money stays saved).
  const sav = await rows(
    db,
    `SELECT t.type, CASE WHEN tw.kind='savings' AND w.kind<>'savings' THEN t.to_currency ELSE t.currency END currency, t.date,
            CASE
              WHEN t.type='transfer' AND tw.kind='savings' AND w.kind<>'savings' THEN t.to_amount
              WHEN t.type='transfer' AND w.kind='savings' AND tw.kind<>'savings' THEN -t.amount
              WHEN t.type<>'transfer' AND w.kind='savings' AND t.type IN ('income','refund','debt_in','adjustment') THEN t.amount
              WHEN t.type<>'transfer' AND w.kind='savings' AND t.type IN ('expense','debt_out') THEN -t.amount
              ELSE 0 END amount, NULL rate_to_base, NULL base_currency
       FROM transactions t JOIN wallets w ON w.id=t.wallet_id LEFT JOIN wallets tw ON tw.id=t.to_wallet_id
      WHERE t.date BETWEEN ? AND ? AND (w.kind='savings' OR tw.kind='savings')`,
    [from, to],
  );
  const resv = await rows(
    db,
    `SELECT kind type, currency, date, CASE WHEN kind='release' THEN -amount ELSE amount END amount, NULL rate_to_base, NULL base_currency
       FROM allocations WHERE kind IN ('reserve','release') AND date BETWEEN ? AND ?`,
    [from, to],
  );
  const unalloc = await rows(
    db,
    `SELECT t.type, t.currency, t.date,
            t.amount - COALESCE((SELECT SUM(a.amount) FROM allocations a WHERE a.income_tx_id=t.id AND a.kind IN ('transfer','reserve')),0) amount,
            t.rate_to_base, t.base_currency
       FROM transactions t WHERE t.type='income' AND t.date BETWEEN ? AND ?`,
    [from, to],
  );
  const parts: ConvertedTotal[] = [];
  const c = async (r: Row[]) => {
    const x = await convertHistorical(db, r, currency);
    parts.push(x);
    return x.total;
  };
  const income = await c(inc);
  const expenses = await c(exp);
  const donations = await c(don);
  const essentialExpenses = await c(ess);
  const savedNet = await c(sav);
  const reservedNet = await c(resv);
  const unallocatedIncome = await c(unalloc);
  const missing = [...new Set(parts.flatMap((p) => Object.keys(p.missing)))];
  return {
    from, to, currency, income, expenses, donations, essentialExpenses, savedNet, reservedNet, unallocatedIncome,
    netCashFlow: income - expenses,
    savingsRate: income > 0 ? savedNet / income : null,
    complete: missing.length === 0,
    missing,
  };
}

export interface SourceBreakdown {
  source_id: string | null;
  name: string | null;
  type: string | null;
  total: number;
  share: number;
  count: number;
}

/** Actual received income per source, converted at each payment's historical rate. */
export async function incomeBySource(db: Db, from: string, to: string, currency: string): Promise<{ items: SourceBreakdown[]; total: number; complete: boolean; missing: string[] }> {
  const r = await db.all<Row & { source_id: string | null; name: string | null; stype: string | null }>(
    `SELECT t.type, t.currency, t.date, t.amount, t.rate_to_base, t.base_currency, t.income_source_id source_id, s.name, s.type stype
       FROM transactions t LEFT JOIN income_sources s ON s.id=t.income_source_id
      WHERE t.type='income' AND t.date BETWEEN ? AND ?`,
    [from, to],
  );
  const groups = new Map<string, { rows: Row[]; name: string | null; type: string | null; source_id: string | null }>();
  for (const x of r) {
    const k = x.source_id ?? '__none__';
    if (!groups.has(k)) groups.set(k, { rows: [], name: x.name, type: x.stype, source_id: x.source_id });
    groups.get(k)!.rows.push(x);
  }
  const items: SourceBreakdown[] = [];
  const missing = new Set<string>();
  let total = 0;
  for (const g of groups.values()) {
    const cv = await convertHistorical(db, g.rows, currency);
    Object.keys(cv.missing).forEach((m) => missing.add(m));
    total += cv.total;
    items.push({ source_id: g.source_id, name: g.name, type: g.type, total: cv.total, share: 0, count: g.rows.length });
  }
  for (const i of items) i.share = total > 0 ? i.total / total : 0;
  items.sort((a, b) => b.total - a.total);
  return { items, total, complete: missing.size === 0, missing: [...missing] };
}

/** Month-end savings balance (converted) for the last `months` months, for the savings growth chart. */
export async function savingsSeries(db: Db, endDate: string, months: number, currency: string) {
  const out: { month: string; savings: number }[] = [];
  const [y, m] = endDate.split('-').map(Number);
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(y, m - 1 - i + 1, 0); // last day of month
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const asOf = iso > endDate ? endDate : iso;
    const t: CurrencyTotals = {};
    for (const w of await listWallets(db, { includeArchived: true, asOf })) if (w.kind === 'savings' && w.include_in_net_worth) addTo(t, w.currency, w.balance);
    out.push({ month: iso.slice(0, 7), savings: (await convertTotals(db, t, currency, asOf)).total });
  }
  return out;
}

/** Open commitments due up to `until` (remaining amounts), per currency. */
export async function upcomingCommitmentTotals(db: Db, until: string, excludeReserved = false): Promise<CurrencyTotals> {
  const r = await db.all<{ currency: string; remaining: number; alloc: string | null }>(
    `SELECT c.currency, c.allocation_category_id alloc,
            c.amount - COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.commitment_id=c.id AND t.type='expense'),0) remaining
       FROM financial_commitments c WHERE c.status='open' AND c.due_date <= ?`,
    [until],
  );
  // Money already reserved for a commitment's purpose is excluded from "available", so it must not be subtracted again.
  const cover = new Map<string, number>();
  if (excludeReserved) for (const b of await reserveBalances(db)) cover.set(`${b.category_id}|${b.currency}`, b.reserved);
  const out: CurrencyTotals = {};
  for (const x of r) {
    let rem = Math.max(0, x.remaining);
    if (excludeReserved && x.alloc) {
      const k = `${x.alloc}|${x.currency}`;
      const c = cover.get(k) ?? 0;
      const used = Math.min(c, rem);
      cover.set(k, c - used);
      rem -= used;
    }
    if (rem > 0) addTo(out, x.currency, rem);
  }
  return out;
}

/**
 * How much more could safely go to savings now: available money minus open
 * commitments due within `horizonDays` that are not already covered by reserves.
 */
export async function safeToSave(db: Db, currency: string, date: string, horizonDays = 30): Promise<{ amount: number; complete: boolean }> {
  const pos = await financialPosition(db, currency, date);
  const due = await convertTotals(db, await upcomingCommitmentTotals(db, addDays(date, horizonDays), true), currency, date);
  return { amount: Math.max(0, pos.available - due.total), complete: pos.missingRates.length === 0 && due.complete };
}
