/**
 * Donations are actual expenses (so they are inside "total expenses"), tracked
 * separately for reporting. A transaction is a donation when it carries a
 * donation_type or its category is flagged as a donation category.
 */
import type { Db } from '../db/types';
import { fail } from './base';
import { convertHistorical, type DatedAmount } from './fx';
import { createTransaction, type DonationType, type Transaction } from './transactions';

export interface DonationInput {
  walletId: string;
  amount: number;
  date: string;
  recipient?: string | null;
  donationType: DonationType;
  description?: string | null;
  paymentMethod?: string | null;
  incomeSourceId?: string | null;
  categoryId?: string | null;
  /** Pay out of money reserved for donations (allocation category). */
  reserveCategoryId?: string | null;
}

export async function defaultDonationCategory(db: Db): Promise<string | null> {
  return (await db.first<{ id: string }>("SELECT id FROM categories WHERE type='expense' AND is_donation=1 AND archived=0 ORDER BY is_system DESC LIMIT 1"))?.id ?? null;
}

export async function recordDonation(db: Db, d: DonationInput): Promise<Transaction> {
  const categoryId = d.categoryId ?? (await defaultDonationCategory(db));
  if (d.categoryId) {
    const c = await db.first<{ type: string }>('SELECT type FROM categories WHERE id=?', [d.categoryId]);
    if (!c || c.type !== 'expense') fail('category_type_mismatch');
  }
  return createTransaction(db, {
    type: 'expense', walletId: d.walletId, amount: d.amount, date: d.date, categoryId, payee: d.recipient ?? null,
    donationType: d.donationType, note: d.description ?? null, paymentMethod: d.paymentMethod ?? null,
    incomeSourceId: d.incomeSourceId ?? null, reserveCategoryId: d.reserveCategoryId ?? null,
  });
}

const DONATION_WHERE = "t.type='expense' AND (t.donation_type IS NOT NULL OR c.is_donation=1)";

export interface DonationStats {
  total: number;
  count: number;
  byRecipient: { recipient: string; total: number; count: number }[];
  byType: { type: string; total: number }[];
  complete: boolean;
  missing: string[];
}

export async function donationStats(db: Db, from: string, to: string, currency: string): Promise<DonationStats> {
  const rows = await db.all<DatedAmount & { payee: string | null; donation_type: string | null }>(
    `SELECT t.currency, t.date, t.amount, t.rate_to_base, t.base_currency, t.payee, t.donation_type
       FROM transactions t LEFT JOIN categories c ON c.id=t.category_id WHERE ${DONATION_WHERE} AND t.date BETWEEN ? AND ?`,
    [from, to],
  );
  const missing = new Set<string>();
  const group = async (key: (r: (typeof rows)[number]) => string) => {
    const m = new Map<string, typeof rows>();
    for (const r of rows) {
      const k = key(r);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(r);
    }
    const out: { key: string; total: number; count: number }[] = [];
    for (const [k, rs] of m) {
      const cv = await convertHistorical(db, rs, currency);
      Object.keys(cv.missing).forEach((x) => missing.add(x));
      out.push({ key: k, total: cv.total, count: rs.length });
    }
    return out.sort((a, b) => b.total - a.total);
  };
  const all = await convertHistorical(db, rows, currency);
  Object.keys(all.missing).forEach((x) => missing.add(x));
  const byRecipient = (await group((r) => r.payee?.trim() || '—')).map((x) => ({ recipient: x.key, total: x.total, count: x.count }));
  const byType = (await group((r) => r.donation_type ?? 'general')).map((x) => ({ type: x.key, total: x.total }));
  return { total: all.total, count: rows.length, byRecipient, byType, complete: missing.size === 0, missing: [...missing] };
}

/** Monthly donation totals for a year (converted at historical rates). */
export async function donationsByMonth(db: Db, year: string, currency: string) {
  const out: { month: string; total: number }[] = [];
  for (let m = 1; m <= 12; m++) {
    const mm = `${year}-${String(m).padStart(2, '0')}`;
    const rows = await db.all<DatedAmount>(
      `SELECT t.currency, t.date, t.amount, t.rate_to_base, t.base_currency FROM transactions t LEFT JOIN categories c ON c.id=t.category_id
        WHERE ${DONATION_WHERE} AND substr(t.date,1,7)=?`,
      [mm],
    );
    out.push({ month: mm, total: (await convertHistorical(db, rows, currency)).total });
  }
  return out;
}
