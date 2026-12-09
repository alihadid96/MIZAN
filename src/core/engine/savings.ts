import { z } from 'zod';
import type { Db } from '../db/types';
import { isValidDate, nowIso, uuid } from '../util';
import { audit, fail } from './base';
import { createTransaction, type Transaction } from './transactions';
import { getWallet, walletBalance } from './wallets';

export interface SavingsGoal {
  id: string;
  name: string;
  wallet_id: string;
  target_amount: number;
  target_date: string | null;
  note: string | null;
  archived: number;
  created_at: string;
  updated_at: string;
}

export const GoalInput = z.object({
  name: z.string().trim().min(1).max(60),
  walletId: z.string(),
  targetAmount: z.number().int().positive(),
  targetDate: z.string().refine(isValidDate, 'invalid_date').nullish(),
  note: z.string().max(500).nullish(),
});
export type GoalInput = z.input<typeof GoalInput>;

export async function createGoal(db: Db, input: GoalInput): Promise<SavingsGoal> {
  const v = GoalInput.parse(input);
  return db.transaction(async () => {
    if (!(await getWallet(db, v.walletId))) fail('wallet_not_found');
    const id = uuid();
    const now = nowIso();
    await db.run(
      'INSERT INTO savings_goals (id,name,wallet_id,target_amount,target_date,note,archived,created_at,updated_at) VALUES (?,?,?,?,?,?,0,?,?)',
      [id, v.name, v.walletId, v.targetAmount, v.targetDate ?? null, v.note ?? null, now, now],
    );
    const g = (await getGoal(db, id))!;
    await audit(db, 'create', 'savings_goal', id, null, g);
    return g;
  });
}

export async function updateGoal(db: Db, id: string, input: GoalInput & { archived?: boolean }): Promise<SavingsGoal> {
  const v = GoalInput.parse(input);
  return db.transaction(async () => {
    const before = await getGoal(db, id);
    if (!before) fail('goal_not_found');
    if (v.walletId !== before.wallet_id) {
      const used = await db.first<{ n: number }>('SELECT COUNT(*) n FROM transactions WHERE goal_id=?', [id]);
      if ((used?.n ?? 0) > 0) fail('goal_wallet_locked');
    }
    await db.run('UPDATE savings_goals SET name=?, wallet_id=?, target_amount=?, target_date=?, note=?, archived=?, updated_at=? WHERE id=?', [
      v.name, v.walletId, v.targetAmount, v.targetDate ?? null, v.note ?? null,
      input.archived === undefined ? before.archived : input.archived ? 1 : 0, nowIso(), id,
    ]);
    const after = (await getGoal(db, id))!;
    await audit(db, 'update', 'savings_goal', id, before, after);
    return after;
  });
}

export async function deleteGoal(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await getGoal(db, id);
    if (!before) fail('goal_not_found');
    // Contribution transfers stay in the ledger (money really moved); they just lose the goal tag.
    await db.run('UPDATE transactions SET goal_id=NULL WHERE goal_id=?', [id]);
    await db.run('DELETE FROM savings_goals WHERE id=?', [id]);
    await audit(db, 'delete', 'savings_goal', id, before, null);
  });
}

export function getGoal(db: Db, id: string): Promise<SavingsGoal | null> {
  return db.first<SavingsGoal>('SELECT * FROM savings_goals WHERE id=?', [id]);
}

/** Contribute: a transfer from `fromWalletId` into the goal's wallet, tagged with the goal. */
export async function contribute(
  db: Db,
  goalId: string,
  fromWalletId: string,
  amount: number,
  date: string,
  opts: { receivedAmount?: number; note?: string } = {},
): Promise<Transaction> {
  const g = await getGoal(db, goalId);
  if (!g) fail('goal_not_found');
  return createTransaction(db, {
    type: 'transfer', walletId: fromWalletId, toWalletId: g.wallet_id, amount,
    toAmount: opts.receivedAmount ?? null, goalId, date, note: opts.note ?? null,
  });
}

/** Withdraw: a transfer out of the goal's wallet back to another wallet. */
export async function withdraw(
  db: Db,
  goalId: string,
  toWalletId: string,
  amount: number,
  date: string,
  opts: { receivedAmount?: number; note?: string } = {},
): Promise<Transaction> {
  const g = await getGoal(db, goalId);
  if (!g) fail('goal_not_found');
  return createTransaction(db, {
    type: 'transfer', walletId: g.wallet_id, toWalletId, amount,
    toAmount: opts.receivedAmount ?? null, goalId, date, note: opts.note ?? null,
  });
}

export interface GoalProgress {
  goal: SavingsGoal;
  currency: string;
  saved: number;
  walletBalance: number;
  ratio: number;
  remaining: number;
  /** Amount per month needed to reach the target by target_date (null if no date). */
  monthlyNeeded: number | null;
}

export async function goalProgress(db: Db, g: SavingsGoal, today: string): Promise<GoalProgress> {
  const w = (await getWallet(db, g.wallet_id))!;
  const r = await db.first<{ inflow: number | null; outflow: number | null }>(
    `SELECT
       SUM(CASE WHEN to_wallet_id=? THEN to_amount ELSE 0 END) AS inflow,
       SUM(CASE WHEN wallet_id=? THEN amount ELSE 0 END) AS outflow
     FROM transactions WHERE goal_id=? AND type='transfer'`,
    [g.wallet_id, g.wallet_id, g.id],
  );
  const saved = (r?.inflow ?? 0) - (r?.outflow ?? 0);
  const remaining = Math.max(0, g.target_amount - saved);
  let monthlyNeeded: number | null = null;
  if (g.target_date && remaining > 0) {
    const [ty, tm] = g.target_date.split('-').map(Number);
    const [cy, cm] = today.split('-').map(Number);
    const months = Math.max(1, (ty - cy) * 12 + (tm - cm));
    monthlyNeeded = Math.ceil(remaining / months);
  }
  return {
    goal: g,
    currency: w.currency,
    saved,
    walletBalance: await walletBalance(db, w.id),
    ratio: Math.min(1, saved / g.target_amount),
    remaining,
    monthlyNeeded,
  };
}

export async function listGoals(db: Db, today: string, includeArchived = false): Promise<GoalProgress[]> {
  const gs = await db.all<SavingsGoal>(`SELECT * FROM savings_goals ${includeArchived ? '' : 'WHERE archived=0'} ORDER BY created_at`);
  const out: GoalProgress[] = [];
  for (const g of gs) out.push(await goalProgress(db, g, today));
  return out;
}
