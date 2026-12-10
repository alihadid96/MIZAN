import { z } from 'zod';
import type { Db } from '../db/types';
import { addDays, addMonths, isValidDate, nowIso, parseDate, uuid } from '../util';
import { audit, fail } from './base';
import { createTransaction } from './transactions';
import { createCommitment } from './commitments';
import { getWallet } from './wallets';

export interface RecurringRule {
  id: string;
  type: 'income' | 'expense' | 'transfer';
  wallet_id: string;
  to_wallet_id: string | null;
  amount: number;
  to_amount: number | null;
  category_id: string | null;
  note: string | null;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
  anchor_day: number | null;
  start_date: string;
  end_date: string | null;
  next_date: string;
  active: number;
  created_at: string;
  updated_at: string;
  /** 1 = post the transaction automatically (e.g. automatic transfers / bank debits). 0 = expected only. */
  auto_post: number;
  income_source_id: string | null;
}

const dateStr = z.string().refine(isValidDate, 'invalid_date');
export const RuleInput = z.object({
  type: z.enum(['income', 'expense', 'transfer']),
  walletId: z.string(),
  toWalletId: z.string().nullish(),
  amount: z.number().int().positive(),
  toAmount: z.number().int().positive().nullish(),
  categoryId: z.string().nullish(),
  note: z.string().max(500).nullish(),
  frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
  interval: z.number().int().min(1).max(365).default(1),
  startDate: dateStr,
  endDate: dateStr.nullish(),
  /**
   * Accounting rule: expected income and unpaid bills are not actual transactions.
   * false (default): income occurrences wait for confirmation, expense occurrences become commitments.
   * true: the transaction is posted automatically on its date (only for truly automatic movements).
   */
  autoPost: z.boolean().default(false),
  incomeSourceId: z.string().nullish(),
});
export type RuleInput = z.input<typeof RuleInput>;

export function nextOccurrence(rule: Pick<RecurringRule, 'frequency' | 'interval' | 'anchor_day'>, from: string): string {
  switch (rule.frequency) {
    case 'daily':
      return addDays(from, rule.interval);
    case 'weekly':
      return addDays(from, 7 * rule.interval);
    case 'monthly':
      return addMonths(from, rule.interval, rule.anchor_day ?? undefined);
    case 'yearly':
      return addMonths(from, 12 * rule.interval, rule.anchor_day ?? undefined);
  }
}

async function validate(db: Db, v: z.infer<typeof RuleInput>) {
  const w = await getWallet(db, v.walletId);
  if (!w) fail('wallet_not_found');
  if (v.type === 'transfer') {
    if (!v.toWalletId || v.toWalletId === v.walletId) fail('transfer_same_wallet');
    const to = await getWallet(db, v.toWalletId);
    if (!to) fail('wallet_not_found');
    if (to.currency !== w.currency && v.toAmount == null) fail('transfer_needs_received_amount');
  }
  if (v.endDate && v.endDate < v.startDate) fail('end_before_start');
}

export async function createRule(db: Db, input: RuleInput): Promise<RecurringRule> {
  const v = RuleInput.parse(input);
  return db.transaction(async () => {
    await validate(db, v);
    const id = uuid();
    const now = nowIso();
    await db.run(
      `INSERT INTO recurring_rules (id,type,wallet_id,to_wallet_id,amount,to_amount,category_id,note,frequency,interval,anchor_day,
        start_date,end_date,next_date,active,created_at,updated_at,auto_post,income_source_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?,?)`,
      [
        id, v.type, v.walletId, v.type === 'transfer' ? v.toWalletId! : null, v.amount, v.type === 'transfer' ? v.toAmount ?? null : null,
        v.type === 'transfer' ? null : v.categoryId ?? null, v.note ?? null, v.frequency, v.interval,
        parseDate(v.startDate).getDate(), v.startDate, v.endDate ?? null, v.startDate, now, now, v.autoPost ? 1 : 0,
        v.type === 'income' ? v.incomeSourceId ?? null : null,
      ],
    );
    const r = (await getRule(db, id))!;
    await audit(db, 'create', 'recurring_rule', id, null, r);
    return r;
  });
}

export async function updateRule(db: Db, id: string, input: RuleInput & { active?: boolean }): Promise<RecurringRule> {
  const v = RuleInput.parse(input);
  return db.transaction(async () => {
    const before = await getRule(db, id);
    if (!before) fail('rule_not_found');
    await validate(db, v);
    // Changing the schedule restarts from the new start date unless it is already posted past it.
    const scheduleChanged =
      v.startDate !== before.start_date || v.frequency !== before.frequency || v.interval !== before.interval;
    const next = scheduleChanged ? (v.startDate > before.next_date ? v.startDate : before.next_date) : before.next_date;
    await db.run(
      `UPDATE recurring_rules SET type=?, wallet_id=?, to_wallet_id=?, amount=?, to_amount=?, category_id=?, note=?, frequency=?, interval=?,
        anchor_day=?, start_date=?, end_date=?, next_date=?, active=?, updated_at=?, auto_post=?, income_source_id=? WHERE id=?`,
      [
        v.type, v.walletId, v.type === 'transfer' ? v.toWalletId! : null, v.amount, v.type === 'transfer' ? v.toAmount ?? null : null,
        v.type === 'transfer' ? null : v.categoryId ?? null, v.note ?? null, v.frequency, v.interval,
        parseDate(v.startDate).getDate(), v.startDate, v.endDate ?? null, next,
        input.active === undefined ? before.active : input.active ? 1 : 0, nowIso(), v.autoPost ? 1 : 0,
        v.type === 'income' ? v.incomeSourceId ?? null : null, id,
      ],
    );
    const after = (await getRule(db, id))!;
    await audit(db, 'update', 'recurring_rule', id, before, after);
    return after;
  });
}

export async function deleteRule(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await getRule(db, id);
    if (!before) fail('rule_not_found');
    await db.run('DELETE FROM recurring_rules WHERE id=?', [id]); // posted transactions keep, link set NULL
    await audit(db, 'delete', 'recurring_rule', id, before, null);
  });
}

export function getRule(db: Db, id: string): Promise<RecurringRule | null> {
  return db.first<RecurringRule>('SELECT * FROM recurring_rules WHERE id=?', [id]);
}

export function listRules(db: Db): Promise<RecurringRule[]> {
  return db.all<RecurringRule>('SELECT * FROM recurring_rules ORDER BY active DESC, next_date');
}

/**
 * Processes due occurrences up to `today` (inclusive):
 *  - auto_post rules: post the transaction (idempotent via unique (rule, occurrence) index)
 *  - expense rules (not auto): create a financial commitment (a bill to pay, NOT an expense)
 *  - income / transfer rules (not auto): left pending until the user confirms them
 * Each step is atomic together with the next_date advance. Max 400 occurrences per rule per run.
 */
export async function processDueRules(db: Db, today: string): Promise<{ posted: number; commitments: number; errors: { ruleId: string; code: string }[] }> {
  const rules = await db.all<RecurringRule>(
    "SELECT * FROM recurring_rules WHERE active=1 AND next_date <= ? AND (auto_post=1 OR type='expense')",
    [today],
  );
  let posted = 0;
  let commitments = 0;
  const errors: { ruleId: string; code: string }[] = [];
  for (const rule of rules) {
    let r: RecurringRule = rule;
    for (let i = 0; i < 400 && r.next_date <= today; i++) {
      if (r.end_date && r.next_date > r.end_date) {
        await db.run('UPDATE recurring_rules SET active=0, updated_at=? WHERE id=?', [nowIso(), r.id]);
        break;
      }
      try {
        await db.transaction(async () => {
          if (r.auto_post) {
            const exists = await db.first('SELECT 1 FROM transactions WHERE recurring_rule_id=? AND occurrence_date=?', [r.id, r.next_date]);
            if (!exists) {
              await createTransaction(db, ruleTxInput(r, r.next_date), { recurringRuleId: r.id, occurrenceDate: r.next_date });
              posted++;
            }
          } else {
            const exists = await db.first('SELECT 1 FROM financial_commitments WHERE recurring_rule_id=? AND occurrence_date=?', [r.id, r.next_date]);
            if (!exists) {
              const w = (await getWallet(db, r.wallet_id))!;
              await createCommitment(
                db,
                { name: r.note || 'Recurring bill', categoryId: r.category_id, amount: r.amount, currency: w.currency, dueDate: r.next_date },
                { recurringRuleId: r.id, occurrenceDate: r.next_date },
              );
              commitments++;
            }
          }
          await db.run('UPDATE recurring_rules SET next_date=?, updated_at=? WHERE id=?', [nextOccurrence(r, r.next_date), nowIso(), r.id]);
        });
      } catch (e) {
        errors.push({ ruleId: r.id, code: (e as { code?: string }).code ?? 'unknown' });
        break;
      }
      r = (await getRule(db, r.id))!;
    }
  }
  return { posted, commitments, errors };
}

function ruleTxInput(r: RecurringRule, date: string, o: { walletId?: string; amount?: number } = {}) {
  const base = { walletId: o.walletId ?? r.wallet_id, amount: o.amount ?? r.amount, date, note: r.note };
  return r.type === 'transfer'
    ? { ...base, type: 'transfer' as const, toWalletId: r.to_wallet_id!, toAmount: r.to_amount }
    : r.type === 'income'
      ? { ...base, type: 'income' as const, categoryId: r.category_id, incomeSourceId: r.income_source_id }
      : { ...base, type: 'expense' as const, categoryId: r.category_id };
}

/** Expected income / transfers that are due and waiting for the user to confirm they actually happened. */
export async function pendingOccurrences(db: Db, today: string): Promise<{ rule: RecurringRule; date: string }[]> {
  const rules = await db.all<RecurringRule>("SELECT * FROM recurring_rules WHERE active=1 AND auto_post=0 AND type<>'expense' AND next_date<=?", [today]);
  const out: { rule: RecurringRule; date: string }[] = [];
  for (const r of rules) {
    let d = r.next_date;
    for (let i = 0; i < 60 && d <= today && (!r.end_date || d <= r.end_date); i++) {
      out.push({ rule: r, date: d });
      d = nextOccurrence(r, d);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Confirms that a pending occurrence really happened (optionally with a different amount / wallet). */
export async function confirmOccurrence(db: Db, ruleId: string, date: string, o: { walletId?: string; amount?: number } = {}) {
  return db.transaction(async () => {
    const r = await getRule(db, ruleId);
    if (!r) fail('rule_not_found');
    if (date !== r.next_date) fail('confirm_in_order');
    const tx = await createTransaction(db, ruleTxInput(r, date, o), { recurringRuleId: r.id, occurrenceDate: date });
    await db.run('UPDATE recurring_rules SET next_date=?, updated_at=? WHERE id=?', [nextOccurrence(r, date), nowIso(), r.id]);
    return tx;
  });
}

/** Marks a pending occurrence as not happening (e.g. salary skipped). */
export async function skipOccurrence(db: Db, ruleId: string, date: string): Promise<void> {
  await db.transaction(async () => {
    const r = await getRule(db, ruleId);
    if (!r) fail('rule_not_found');
    if (date !== r.next_date) fail('confirm_in_order');
    await db.run('UPDATE recurring_rules SET next_date=?, updated_at=? WHERE id=?', [nextOccurrence(r, date), nowIso(), r.id]);
    await audit(db, 'update', 'recurring_rule', r.id, { next_date: date }, { skipped: date });
  });
}

/** Upcoming occurrences (not yet posted) within [from, to], for forecasts and the dashboard. */
export async function upcomingOccurrences(db: Db, to: string): Promise<{ rule: RecurringRule; date: string }[]> {
  const rules = await db.all<RecurringRule>('SELECT * FROM recurring_rules WHERE active=1');
  const out: { rule: RecurringRule; date: string }[] = [];
  for (const r of rules) {
    let d = r.next_date;
    for (let i = 0; i < 1000 && d <= to; i++) {
      if (r.end_date && d > r.end_date) break;
      out.push({ rule: r, date: d });
      d = nextOccurrence(r, d);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
