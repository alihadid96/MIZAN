/**
 * Insights built ONLY from data in the database. Each insight is a translation
 * key plus the real numbers behind it; nothing is generated when the data for
 * it does not exist.
 */
import type { Db } from '../db/types';
import { addDays, addMonths, endOfMonth, startOfMonth } from '../util';
import { convertTotals } from './fx';
import { financialPosition, incomeBySource, periodSummary, safeToSave, upcomingCommitmentTotals } from './position';

export interface Insight {
  key: string;
  vars: Record<string, string | number>;
  /** Minor-unit amounts in `vars` that the UI should format as money. */
  money?: string[];
  tone: 'good' | 'info' | 'warn';
}

export async function generateInsights(db: Db, today: string, currency: string): Promise<Insight[]> {
  const out: Insight[] = [];
  const from = startOfMonth(today);
  const cur = await periodSummary(db, from, today, currency);
  const prevFrom = addMonths(from, -1);
  const prevSameDay = addMonths(today, -1);
  const prev = await periodSummary(db, prevFrom, prevSameDay < endOfMonth(prevFrom) ? prevSameDay : endOfMonth(prevFrom), currency);
  const m = (k: string) => [k];

  if (cur.income > 0) {
    out.push({ key: 'ins_total_income', vars: { a: cur.income }, money: m('a'), tone: 'info' });
    const src = await incomeBySource(db, from, today, currency);
    const top = src.items[0];
    if (top && top.name && src.items.length > 1) {
      out.push({ key: 'ins_top_source', vars: { n: top.name, p: Math.round(top.share * 100) }, tone: 'info' });
    }
    const freelance = src.items.filter((i) => ['freelance', 'project', 'consulting'].includes(i.type ?? '')).reduce((s, i) => s + i.share, 0);
    if (freelance > 0 && freelance < 1) out.push({ key: 'ins_freelance_share', vars: { p: Math.round(freelance * 100) }, tone: 'info' });
    if (cur.savedNet > 0) out.push({ key: 'ins_saved_pct', vars: { p: Math.round((cur.savedNet / cur.income) * 100), a: cur.savedNet }, money: m('a'), tone: 'good' });
  }
  if (cur.donations > 0) out.push({ key: 'ins_donated', vars: { a: cur.donations }, money: m('a'), tone: 'good' });
  if (prev.expenses > 0 && cur.expenses > 0) {
    const change = Math.round(((cur.expenses - prev.expenses) / prev.expenses) * 100);
    if (Math.abs(change) >= 5) out.push({ key: change > 0 ? 'ins_expenses_up' : 'ins_expenses_down', vars: { p: Math.abs(change) }, tone: change > 0 ? 'warn' : 'good' });
  }
  if (cur.unallocatedIncome > 0 && cur.income > 0) out.push({ key: 'ins_unallocated', vars: { a: cur.unallocatedIncome }, money: m('a'), tone: 'info' });

  const pos = await financialPosition(db, currency, today);
  if (pos.available < 0) out.push({ key: 'ins_overcommitted', vars: { a: -pos.available }, money: m('a'), tone: 'warn' });
  const safe = await safeToSave(db, currency, today);
  if (safe.amount > 0 && cur.income > 0) out.push({ key: 'ins_can_save', vars: { a: safe.amount }, money: m('a'), tone: 'good' });

  const upcoming = await upcomingCommitmentTotals(db, addDays(today, 14));
  const up = await convertTotals(db, upcoming, currency, today);
  if (up.total > 0) {
    const n = (await db.first<{ n: number }>("SELECT COUNT(*) n FROM financial_commitments WHERE status='open' AND due_date<=?", [addDays(today, 14)]))?.n ?? 0;
    out.push({ key: 'ins_upcoming', vars: { n, a: up.total }, money: m('a'), tone: 'warn' });
  }
  if (!cur.complete || pos.missingRates.length) out.push({ key: 'ins_missing_rates', vars: { c: [...new Set([...cur.missing, ...pos.missingRates])].join(', ') }, tone: 'warn' });
  return out;
}
