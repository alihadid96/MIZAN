import { z } from 'zod';
import type { Db } from '../db/types';
import { isValidCurrency, sum } from '../money';
import { nowIso, uuid } from '../util';
import { audit, fail } from './base';

export const WALLET_KINDS = ['cash', 'bank', 'card', 'savings', 'ewallet', 'other'] as const;

export const WalletInput = z.object({
  name: z.string().trim().min(1).max(60),
  kind: z.enum(WALLET_KINDS),
  currency: z.string().refine(isValidCurrency, 'invalid_currency'),
  openingBalance: z.number().int().default(0),
  color: z.string().max(16).nullish(),
  icon: z.string().max(32).nullish(),
  includeInNetWorth: z.boolean().default(true),
  // Savings-account fields (used when kind = 'savings')
  targetAmount: z.number().int().positive().nullish(),
  targetDate: z.string().nullish(),
  priority: z.number().int().min(0).max(10).default(0),
  description: z.string().max(500).nullish(),
  savingsType: z.enum(['general', 'emergency', 'car', 'house', 'travel', 'investment', 'custom']).nullish(),
});
export type WalletInput = z.input<typeof WalletInput>;

export interface Wallet {
  id: string;
  name: string;
  kind: (typeof WALLET_KINDS)[number];
  currency: string;
  opening_balance: number;
  color: string | null;
  icon: string | null;
  include_in_net_worth: number;
  archived: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
  target_amount: number | null;
  target_date: string | null;
  priority: number;
  description: string | null;
  savings_type: string | null;
}

export interface WalletWithBalance extends Wallet {
  balance: number;
}

export async function createWallet(db: Db, input: WalletInput): Promise<Wallet> {
  const v = WalletInput.parse(input);
  return db.transaction(async () => {
    const id = uuid();
    const now = nowIso();
    const order = (await db.first<{ n: number }>('SELECT COALESCE(MAX(sort_order),0)+1 AS n FROM wallets'))?.n ?? 1;
    await db.run(
      `INSERT INTO wallets (id,name,kind,currency,opening_balance,color,icon,include_in_net_worth,archived,sort_order,created_at,updated_at,
         target_amount,target_date,priority,description,savings_type)
       VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?,?)`,
      [
        id, v.name, v.kind, v.currency, v.openingBalance, v.color ?? null, v.icon ?? null, v.includeInNetWorth ? 1 : 0, order, now, now,
        v.targetAmount ?? null, v.targetDate || null, v.priority, v.description ?? null, v.kind === 'savings' ? v.savingsType ?? 'general' : null,
      ],
    );
    const w = (await getWallet(db, id))!;
    await audit(db, 'create', 'wallet', id, null, w);
    return w;
  });
}

export async function updateWallet(
  db: Db,
  id: string,
  patch: Partial<Omit<WalletInput, 'currency'>> & { archived?: boolean },
): Promise<Wallet> {
  return db.transaction(async () => {
    const before = await getWallet(db, id);
    if (!before) fail('wallet_not_found');
    const v = WalletInput.parse({
      name: patch.name ?? before.name,
      kind: patch.kind ?? before.kind,
      currency: before.currency, // currency is immutable once created
      openingBalance: patch.openingBalance ?? before.opening_balance,
      color: patch.color !== undefined ? patch.color : before.color,
      icon: patch.icon !== undefined ? patch.icon : before.icon,
      includeInNetWorth: patch.includeInNetWorth ?? !!before.include_in_net_worth,
      targetAmount: patch.targetAmount !== undefined ? patch.targetAmount : before.target_amount,
      targetDate: patch.targetDate !== undefined ? patch.targetDate : before.target_date,
      priority: patch.priority ?? before.priority,
      description: patch.description !== undefined ? patch.description : before.description,
      savingsType: (patch.savingsType !== undefined ? patch.savingsType : before.savings_type) as WalletInput['savingsType'],
    });
    await db.run(
      `UPDATE wallets SET name=?, kind=?, opening_balance=?, color=?, icon=?, include_in_net_worth=?, archived=?, updated_at=?,
         target_amount=?, target_date=?, priority=?, description=?, savings_type=? WHERE id=?`,
      [
        v.name, v.kind, v.openingBalance, v.color ?? null, v.icon ?? null, v.includeInNetWorth ? 1 : 0,
        patch.archived === undefined ? before.archived : patch.archived ? 1 : 0, nowIso(),
        v.targetAmount ?? null, v.targetDate || null, v.priority, v.description ?? null, v.kind === 'savings' ? v.savingsType ?? 'general' : null, id,
      ],
    );
    const after = (await getWallet(db, id))!;
    await audit(db, 'update', 'wallet', id, before, after);
    return after;
  });
}

/** Deletes a wallet only when nothing references it; otherwise archive it. */
export async function deleteWallet(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await getWallet(db, id);
    if (!before) fail('wallet_not_found');
    const used = await db.first<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM transactions WHERE wallet_id=?1 OR to_wallet_id=?1)
            + (SELECT COUNT(*) FROM recurring_rules WHERE wallet_id=?1 OR to_wallet_id=?1)
            + (SELECT COUNT(*) FROM savings_goals WHERE wallet_id=?1) AS n`,
      [id],
    );
    if ((used?.n ?? 0) > 0) fail('wallet_in_use');
    await db.run('DELETE FROM wallets WHERE id=?', [id]);
    await audit(db, 'delete', 'wallet', id, before, null);
  });
}

export function getWallet(db: Db, id: string): Promise<Wallet | null> {
  return db.first<Wallet>('SELECT * FROM wallets WHERE id=?', [id]);
}

/**
 * Balance = opening + income + refunds - expense - transfers out + transfers in
 *         + debt_in - debt_out + adjustments (signed).
 * Computed from the ledger every time, so it can never drift.
 */
export async function walletBalance(db: Db, id: string, asOf?: string): Promise<number> {
  const w = await getWallet(db, id);
  if (!w) fail('wallet_not_found');
  const dateFilter = asOf ? 'AND date <= ?' : '';
  const p = asOf ? [id, asOf, id, asOf] : [id, id];
  const row = await db.first<{ outflow: number | null; inflow: number | null }>(
    `SELECT
      (SELECT SUM(CASE WHEN type IN ('income','refund','debt_in','adjustment') THEN amount
                       WHEN type IN ('expense','debt_out','transfer') THEN -amount ELSE 0 END)
         FROM transactions WHERE wallet_id=? ${dateFilter}) AS outflow,
      (SELECT SUM(to_amount) FROM transactions WHERE type='transfer' AND to_wallet_id=? ${dateFilter}) AS inflow`,
    p,
  );
  return sum([w.opening_balance, row?.outflow ?? 0, row?.inflow ?? 0]);
}

export async function listWallets(db: Db, opts: { includeArchived?: boolean; asOf?: string } = {}): Promise<WalletWithBalance[]> {
  const ws = await db.all<Wallet>(
    `SELECT * FROM wallets ${opts.includeArchived ? '' : 'WHERE archived=0'} ORDER BY sort_order, created_at`,
  );
  const out: WalletWithBalance[] = [];
  for (const w of ws) out.push({ ...w, balance: await walletBalance(db, w.id, opts.asOf) });
  return out;
}

/** Records a balance correction as an explicit, audited adjustment (never income/expense). */
export async function reconcileWallet(db: Db, id: string, actualBalance: number, date: string, note?: string): Promise<number> {
  return db.transaction(async () => {
    const w = await getWallet(db, id);
    if (!w) fail('wallet_not_found');
    const current = await walletBalance(db, id);
    const delta = actualBalance - current;
    if (delta === 0) return 0;
    const txId = uuid();
    const now = nowIso();
    await db.run(
      `INSERT INTO transactions (id,type,wallet_id,amount,currency,date,note,created_at,updated_at)
       VALUES (?, 'adjustment', ?, ?, ?, ?, ?, ?, ?)`,
      [txId, id, delta, w.currency, date, note ?? null, now, now],
    );
    await audit(db, 'create', 'transaction', txId, null, { type: 'adjustment', wallet_id: id, amount: delta, date });
    return delta;
  });
}
