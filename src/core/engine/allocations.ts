/**
 * Money allocation engine.
 *
 * Allocating is NEVER an expense:
 *  - savings allocation  -> a real transfer into a savings wallet (kind 'transfer')
 *  - reserve allocation  -> money earmarked inside the spending wallets (kind 'reserve'); no money moves
 *  - release             -> un-earmarks reserved money (kind 'release')
 * A reserve is consumed when an actual expense is paid "from" it (transactions.reserve_category_id).
 *
 *   reserved(category, currency) = max(0, Σ reserve − Σ release − Σ expenses paid from the reserve)
 *   available(currency)          = Σ spending-wallet balances − Σ reserved   (see position.ts)
 */
import { z } from 'zod';
import type { Db } from '../db/types';
import { addTo, isValidCurrency, type CurrencyTotals } from '../money';
import { isValidDate, nowIso, uuid } from '../util';
import { audit, fail } from './base';
import { allocatedFromIncome, createTransaction, getTransaction } from './transactions';
import { getWallet, walletBalance } from './wallets';

export interface AllocationCategory {
  id: string;
  name: string;
  name_ar: string | null;
  kind: 'savings' | 'reserve';
  wallet_id: string | null;
  expense_category_id: string | null;
  color: string | null;
  icon: string | null;
  is_system: number;
  archived: number;
  sort_order: number;
  created_at: string;
}

export interface Allocation {
  id: string;
  income_tx_id: string | null;
  category_id: string;
  kind: 'transfer' | 'reserve' | 'release';
  amount: number;
  currency: string;
  date: string;
  transfer_tx_id: string | null;
  note: string | null;
  created_at: string;
}

export const DEFAULT_ALLOCATION_CATEGORIES: { key: string; name: string; nameAr: string; kind: 'savings' | 'reserve'; color: string; icon: string; expenseCategory?: string }[] = [
  { key: 'savings', name: 'Personal Savings', nameAr: 'ادخار شخصي', kind: 'savings', color: '#0F766E', icon: 'archive' },
  { key: 'emergency', name: 'Emergency Fund', nameAr: 'صندوق الطوارئ', kind: 'savings', color: '#B45309', icon: 'shield' },
  { key: 'investments', name: 'Investments', nameAr: 'استثمار', kind: 'savings', color: '#4338CA', icon: 'trending-up' },
  { key: 'travel', name: 'Travel', nameAr: 'سفر', kind: 'savings', color: '#0369A1', icon: 'map' },
  { key: 'donations', name: 'Donations & Charity', nameAr: 'تبرعات وصدقات', kind: 'reserve', color: '#00695C', icon: 'heart', expenseCategory: 'Charity' },
  { key: 'monthly', name: 'Monthly Expenses', nameAr: 'مصاريف شهرية', kind: 'reserve', color: '#E65100', icon: 'shopping-cart', expenseCategory: 'Food & groceries' },
  { key: 'rent', name: 'Rent', nameAr: 'إيجار', kind: 'reserve', color: '#6D4C41', icon: 'home', expenseCategory: 'Rent & housing' },
  { key: 'bills', name: 'Bills', nameAr: 'فواتير', kind: 'reserve', color: '#F9A825', icon: 'zap', expenseCategory: 'Utilities' },
  { key: 'family', name: 'Family Support', nameAr: 'دعم العائلة', kind: 'reserve', color: '#5D4037', icon: 'users', expenseCategory: 'Family' },
  { key: 'personal', name: 'Personal Spending', nameAr: 'مصروف شخصي', kind: 'reserve', color: '#6A1B9A', icon: 'smile', expenseCategory: 'Entertainment' },
  { key: 'debt', name: 'Debt Repayment', nameAr: 'سداد ديون', kind: 'reserve', color: '#B91C1C', icon: 'credit-card' },
];

export async function seedAllocationCategories(db: Db): Promise<void> {
  const n = (await db.first<{ n: number }>('SELECT COUNT(*) n FROM allocation_categories'))?.n ?? 0;
  if (n > 0) return;
  const now = nowIso();
  let i = 0;
  for (const c of DEFAULT_ALLOCATION_CATEGORIES) {
    const exp = c.expenseCategory
      ? (await db.first<{ id: string }>("SELECT id FROM categories WHERE is_system=1 AND type='expense' AND name=?", [c.expenseCategory]))?.id ?? null
      : null;
    await db.run(
      'INSERT INTO allocation_categories (id,name,name_ar,kind,expense_category_id,color,icon,is_system,sort_order,created_at) VALUES (?,?,?,?,?,?,?,1,?,?)',
      [uuid(), c.name, c.nameAr, c.kind, exp, c.color, c.icon, i++, now],
    );
  }
}

export const AllocationCategoryInput = z.object({
  name: z.string().trim().min(1).max(60),
  nameAr: z.string().trim().max(60).nullish(),
  kind: z.enum(['savings', 'reserve']),
  walletId: z.string().nullish(),
  expenseCategoryId: z.string().nullish(),
  color: z.string().max(16).nullish(),
});
export type AllocationCategoryInput = z.input<typeof AllocationCategoryInput>;

async function checkCatLinks(db: Db, v: z.infer<typeof AllocationCategoryInput>) {
  if (v.walletId) {
    const w = await getWallet(db, v.walletId);
    if (!w) fail('wallet_not_found');
    if (v.kind === 'savings' && w.kind !== 'savings') fail('savings_needs_savings_wallet');
  }
  if (v.expenseCategoryId) {
    const c = await db.first<{ type: string }>('SELECT type FROM categories WHERE id=?', [v.expenseCategoryId]);
    if (!c || c.type !== 'expense') fail('category_type_mismatch');
  }
}

export async function createAllocationCategory(db: Db, input: AllocationCategoryInput): Promise<AllocationCategory> {
  const v = AllocationCategoryInput.parse(input);
  return db.transaction(async () => {
    await checkCatLinks(db, v);
    const id = uuid();
    const order = (await db.first<{ n: number }>('SELECT COALESCE(MAX(sort_order),0)+1 n FROM allocation_categories'))?.n ?? 0;
    await db.run(
      'INSERT INTO allocation_categories (id,name,name_ar,kind,wallet_id,expense_category_id,color,sort_order,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [id, v.name, v.nameAr ?? null, v.kind, v.walletId ?? null, v.expenseCategoryId ?? null, v.color ?? null, order, nowIso()],
    );
    const c = (await getAllocationCategory(db, id))!;
    await audit(db, 'create', 'allocation_category', id, null, c);
    return c;
  });
}

export async function updateAllocationCategory(db: Db, id: string, input: AllocationCategoryInput & { archived?: boolean }): Promise<AllocationCategory> {
  const v = AllocationCategoryInput.parse(input);
  return db.transaction(async () => {
    const before = await getAllocationCategory(db, id);
    if (!before) fail('allocation_category_not_found');
    if (v.kind !== before.kind && (await db.first('SELECT 1 FROM allocations WHERE category_id=?', [id]))) fail('allocation_kind_locked');
    await checkCatLinks(db, v);
    await db.run('UPDATE allocation_categories SET name=?, name_ar=?, kind=?, wallet_id=?, expense_category_id=?, color=?, archived=? WHERE id=?', [
      v.name, v.nameAr ?? null, v.kind, v.walletId ?? null, v.expenseCategoryId ?? null, v.color ?? null,
      input.archived === undefined ? before.archived : input.archived ? 1 : 0, id,
    ]);
    const after = (await getAllocationCategory(db, id))!;
    await audit(db, 'update', 'allocation_category', id, before, after);
    return after;
  });
}

export async function deleteAllocationCategory(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await getAllocationCategory(db, id);
    if (!before) fail('allocation_category_not_found');
    if (await db.first('SELECT 1 FROM allocations WHERE category_id=?', [id])) fail('allocation_category_in_use');
    await db.run('DELETE FROM allocation_categories WHERE id=?', [id]);
    await audit(db, 'delete', 'allocation_category', id, before, null);
  });
}

export function getAllocationCategory(db: Db, id: string): Promise<AllocationCategory | null> {
  return db.first<AllocationCategory>('SELECT * FROM allocation_categories WHERE id=?', [id]);
}

export function listAllocationCategories(db: Db, includeArchived = false): Promise<AllocationCategory[]> {
  return db.all<AllocationCategory>(`SELECT * FROM allocation_categories ${includeArchived ? '' : 'WHERE archived=0'} ORDER BY sort_order, name`);
}

// ---------------------------------------------------------------------------
// Reserves & availability

export interface ReserveBalance {
  category_id: string;
  currency: string;
  reserved: number; // never negative
  allocatedTotal: number;
  released: number;
  used: number;
}

export async function reserveBalances(db: Db, asOf?: string): Promise<ReserveBalance[]> {
  const df = asOf ? 'AND date <= ?' : '';
  const p = asOf ? [asOf] : [];
  const alloc = await db.all<{ category_id: string; currency: string; kind: string; s: number }>(
    `SELECT category_id, currency, kind, SUM(amount) s FROM allocations WHERE kind IN ('reserve','release') ${df} GROUP BY 1,2,3`,
    p,
  );
  const used = await db.all<{ category_id: string; currency: string; s: number }>(
    `SELECT reserve_category_id category_id, currency, SUM(amount) s FROM transactions
      WHERE type='expense' AND reserve_category_id IS NOT NULL ${df} GROUP BY 1,2`,
    p,
  );
  const map = new Map<string, ReserveBalance>();
  const get = (c: string, cur: string) => {
    const k = `${c}|${cur}`;
    if (!map.has(k)) map.set(k, { category_id: c, currency: cur, reserved: 0, allocatedTotal: 0, released: 0, used: 0 });
    return map.get(k)!;
  };
  for (const a of alloc) {
    const r = get(a.category_id, a.currency);
    if (a.kind === 'reserve') r.allocatedTotal += a.s;
    else r.released += a.s;
  }
  for (const u of used) get(u.category_id, u.currency).used += u.s;
  for (const r of map.values()) r.reserved = Math.max(0, r.allocatedTotal - r.released - r.used);
  return [...map.values()];
}

export async function reservedByCurrency(db: Db, asOf?: string): Promise<CurrencyTotals> {
  const out: CurrencyTotals = {};
  for (const r of await reserveBalances(db, asOf)) if (r.reserved) addTo(out, r.currency, r.reserved);
  return out;
}

/** Spendable balance in one currency: non-savings wallets counted in net worth, minus reserves. */
export async function availableIn(db: Db, currency: string): Promise<number> {
  const ws = await db.all<{ id: string }>("SELECT id FROM wallets WHERE kind <> 'savings' AND include_in_net_worth=1 AND currency=?", [currency]);
  let cash = 0;
  for (const w of ws) cash += await walletBalance(db, w.id);
  return cash - ((await reservedByCurrency(db))[currency] ?? 0);
}

// ---------------------------------------------------------------------------
// Allocating

const dateStr = z.string().refine(isValidDate, 'invalid_date');
export const AllocateInput = z.object({
  categoryId: z.string(),
  amount: z.number().int().positive('amount_must_be_positive'),
  /** Optional: the received income being distributed. */
  incomeTxId: z.string().nullish(),
  /** Source wallet for savings transfers when not allocating from an income. */
  walletId: z.string().nullish(),
  /** Currency for a reserve not linked to an income. */
  currency: z.string().refine(isValidCurrency, 'invalid_currency').nullish(),
  /** Amount arriving in the savings wallet when its currency differs. */
  receivedAmount: z.number().int().positive().nullish(),
  date: dateStr,
  note: z.string().max(500).nullish(),
});
export type AllocateInput = z.input<typeof AllocateInput>;

export async function allocate(db: Db, input: AllocateInput): Promise<Allocation> {
  const v = AllocateInput.parse(input);
  return db.transaction(async () => {
    const cat = await getAllocationCategory(db, v.categoryId);
    if (!cat) fail('allocation_category_not_found');

    let currency = v.currency ?? null;
    let sourceWalletId = v.walletId ?? null;
    if (v.incomeTxId) {
      const inc = await getTransaction(db, v.incomeTxId);
      if (!inc || inc.type !== 'income') fail('income_not_found');
      const already = await allocatedFromIncome(db, inc.id);
      if (already + v.amount > inc.amount) fail('allocation_exceeds_income', { unallocated: inc.amount - already });
      currency = inc.currency;
      sourceWalletId = sourceWalletId ?? inc.wallet_id;
    }

    if (cat.kind === 'savings') {
      if (!cat.wallet_id) fail('allocation_needs_wallet');
      if (!sourceWalletId) fail('wallet_not_found');
      const src = (await getWallet(db, sourceWalletId))!;
      if (!src) fail('wallet_not_found');
      if (src.kind === 'savings') fail('savings_from_savings');
      if (currency && src.currency !== currency) fail('allocation_currency_mismatch');
      currency = src.currency;
      const avail = await availableIn(db, currency);
      if (v.amount > avail) fail('allocation_exceeds_available', { available: avail });
      const tx = await createTransaction(db, {
        type: 'transfer', walletId: src.id, toWalletId: cat.wallet_id, amount: v.amount, toAmount: v.receivedAmount ?? null,
        date: v.date, note: v.note ?? cat.name,
      });
      return insertAllocation(db, { ...v, currency, kind: 'transfer', transferTxId: tx.id });
    }

    if (!currency) fail('allocation_needs_currency');
    const avail = await availableIn(db, currency);
    if (v.amount > avail) fail('allocation_exceeds_available', { available: avail });
    return insertAllocation(db, { ...v, currency, kind: 'reserve', transferTxId: null });
  });
}

async function insertAllocation(
  db: Db,
  a: { categoryId: string; amount: number; incomeTxId?: string | null; currency: string; date: string; note?: string | null; kind: Allocation['kind']; transferTxId: string | null },
): Promise<Allocation> {
  const id = uuid();
  await db.run(
    'INSERT INTO allocations (id,income_tx_id,category_id,kind,amount,currency,date,transfer_tx_id,note,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
    [id, a.incomeTxId ?? null, a.categoryId, a.kind, a.amount, a.currency, a.date, a.transferTxId, a.note ?? null, nowIso()],
  );
  const row = (await db.first<Allocation>('SELECT * FROM allocations WHERE id=?', [id]))!;
  await audit(db, 'create', 'allocation', id, null, row);
  return row;
}

/** Returns reserved money to "available". Cannot release more than is reserved. */
export async function releaseReserve(db: Db, categoryId: string, currency: string, amount: number, date: string, note?: string): Promise<Allocation> {
  return db.transaction(async () => {
    const cat = await getAllocationCategory(db, categoryId);
    if (!cat) fail('allocation_category_not_found');
    if (cat.kind !== 'reserve') fail('not_a_reserve');
    const r = (await reserveBalances(db)).find((x) => x.category_id === categoryId && x.currency === currency)?.reserved ?? 0;
    if (amount <= 0 || amount > r) fail('release_exceeds_reserved', { reserved: r });
    return insertAllocation(db, { categoryId, amount, currency, date, note, kind: 'release', transferTxId: null });
  });
}

/** Undo an allocation. A savings allocation also removes its transfer (money returns to the source wallet). */
export async function deleteAllocation(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const a = await db.first<Allocation>('SELECT * FROM allocations WHERE id=?', [id]);
    if (!a) fail('allocation_not_found');
    // Removing a reserve is always allowed: anything already paid "from" it simply counts as paid from available money.
    await db.run('DELETE FROM allocations WHERE id=?', [id]);
    if (a.transfer_tx_id) {
      const tx = await getTransaction(db, a.transfer_tx_id);
      await db.run('DELETE FROM transactions WHERE id=?', [a.transfer_tx_id]);
      await audit(db, 'delete', 'transaction', a.transfer_tx_id, tx, null);
    }
    await audit(db, 'delete', 'allocation', id, a, null);
  });
}

export interface AllocationRow extends Allocation {
  category_name: string;
  category_name_ar: string | null;
  category_kind: 'savings' | 'reserve';
  color: string | null;
}

export function listAllocations(db: Db, f: { incomeTxId?: string; from?: string; to?: string; limit?: number } = {}): Promise<AllocationRow[]> {
  const w: string[] = [];
  const p: (string | number)[] = [];
  if (f.incomeTxId) { w.push('a.income_tx_id=?'); p.push(f.incomeTxId); }
  if (f.from) { w.push('a.date>=?'); p.push(f.from); }
  if (f.to) { w.push('a.date<=?'); p.push(f.to); }
  p.push(f.limit ?? 500);
  return db.all<AllocationRow>(
    `SELECT a.*, c.name category_name, c.name_ar category_name_ar, c.kind category_kind, c.color FROM allocations a
       JOIN allocation_categories c ON c.id=a.category_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''}
      ORDER BY a.date DESC, a.created_at DESC LIMIT ?`,
    p,
  );
}

export interface IncomeAllocationStatus {
  incomeTxId: string;
  amount: number;
  currency: string;
  allocated: number;
  unallocated: number;
  items: AllocationRow[];
}

export async function incomeAllocationStatus(db: Db, incomeTxId: string): Promise<IncomeAllocationStatus> {
  const inc = await getTransaction(db, incomeTxId);
  if (!inc || inc.type !== 'income') fail('income_not_found');
  const allocated = await allocatedFromIncome(db, incomeTxId);
  return { incomeTxId, amount: inc.amount, currency: inc.currency, allocated, unallocated: inc.amount - allocated, items: await listAllocations(db, { incomeTxId }) };
}

/** Allocation totals (savings transfers + reserves, net of releases) per category & currency in a period. */
export async function allocationDistribution(db: Db, from: string, to: string) {
  return db.all<{ category_id: string; name: string; name_ar: string | null; color: string | null; kind: string; currency: string; total: number }>(
    `SELECT c.id category_id, c.name, c.name_ar, c.color, c.kind, a.currency,
            SUM(CASE WHEN a.kind='release' THEN -a.amount ELSE a.amount END) total
       FROM allocations a JOIN allocation_categories c ON c.id=a.category_id
      WHERE a.date BETWEEN ? AND ? GROUP BY c.id, a.currency HAVING total <> 0 ORDER BY total DESC`,
    [from, to],
  );
}

// ---------------------------------------------------------------------------
// Templates

export interface AllocationTemplate {
  id: string;
  name: string;
  source_id: string | null;
  source_kind: 'salary' | 'freelance' | 'any' | null;
  is_default: number;
  created_at: string;
  updated_at: string;
}

export interface TemplateItem {
  id: string;
  template_id: string;
  category_id: string;
  mode: 'percent' | 'fixed';
  value: number;
  currency: string | null;
  sort_order: number;
}

export const TemplateInput = z.object({
  name: z.string().trim().min(1).max(60),
  sourceId: z.string().nullish(),
  sourceKind: z.enum(['salary', 'freelance', 'any']).nullish(),
  isDefault: z.boolean().default(false),
  items: z
    .array(
      z.object({
        categoryId: z.string(),
        mode: z.enum(['percent', 'fixed']),
        value: z.number().int().positive(),
        currency: z.string().nullish(),
      }),
    )
    .min(1)
    .refine((items) => items.filter((i) => i.mode === 'percent').reduce((s, i) => s + i.value, 0) <= 10000, 'template_over_100_percent'),
});
export type TemplateInput = z.input<typeof TemplateInput>;

async function writeTemplateItems(db: Db, templateId: string, items: z.infer<typeof TemplateInput>['items']) {
  await db.run('DELETE FROM allocation_template_items WHERE template_id=?', [templateId]);
  let i = 0;
  for (const it of items) {
    if (!(await getAllocationCategory(db, it.categoryId))) fail('allocation_category_not_found');
    if (it.mode === 'fixed' && !it.currency) fail('allocation_needs_currency');
    await db.run('INSERT INTO allocation_template_items (id,template_id,category_id,mode,value,currency,sort_order) VALUES (?,?,?,?,?,?,?)', [
      uuid(), templateId, it.categoryId, it.mode, it.value, it.mode === 'fixed' ? it.currency! : null, i++,
    ]);
  }
}

export async function saveTemplate(db: Db, input: TemplateInput, id?: string): Promise<AllocationTemplate> {
  const v = TemplateInput.parse(input);
  return db.transaction(async () => {
    const now = nowIso();
    const before = id ? await db.first<AllocationTemplate>('SELECT * FROM allocation_templates WHERE id=?', [id]) : null;
    if (id && !before) fail('template_not_found');
    const tid = id ?? uuid();
    if (v.isDefault) await db.run('UPDATE allocation_templates SET is_default=0 WHERE COALESCE(source_kind,\'any\')=COALESCE(?,\'any\') AND source_id IS NULL', [v.sourceKind ?? null]);
    if (before) {
      await db.run('UPDATE allocation_templates SET name=?, source_id=?, source_kind=?, is_default=?, updated_at=? WHERE id=?', [
        v.name, v.sourceId ?? null, v.sourceKind ?? null, v.isDefault ? 1 : 0, now, tid,
      ]);
    } else {
      await db.run('INSERT INTO allocation_templates (id,name,source_id,source_kind,is_default,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', [
        tid, v.name, v.sourceId ?? null, v.sourceKind ?? null, v.isDefault ? 1 : 0, now, now,
      ]);
    }
    await writeTemplateItems(db, tid, v.items);
    const after = (await db.first<AllocationTemplate>('SELECT * FROM allocation_templates WHERE id=?', [tid]))!;
    await audit(db, before ? 'update' : 'create', 'allocation_template', tid, before, { ...after, items: v.items });
    return after;
  });
}

export async function deleteTemplate(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await db.first('SELECT * FROM allocation_templates WHERE id=?', [id]);
    if (!before) fail('template_not_found');
    await db.run('DELETE FROM allocation_templates WHERE id=?', [id]);
    await audit(db, 'delete', 'allocation_template', id, before, null);
  });
}

export async function listTemplates(db: Db): Promise<(AllocationTemplate & { items: TemplateItem[] })[]> {
  const ts = await db.all<AllocationTemplate>('SELECT * FROM allocation_templates ORDER BY is_default DESC, name');
  const out = [];
  for (const t of ts) out.push({ ...t, items: await db.all<TemplateItem>('SELECT * FROM allocation_template_items WHERE template_id=? ORDER BY sort_order', [t.id]) });
  return out;
}

const SALARY_TYPES = ['employment', 'second_employment'];

/** Best template for an income: source-specific > source-kind default > general default. */
export async function templateForIncome(db: Db, incomeSourceId: string | null): Promise<(AllocationTemplate & { items: TemplateItem[] }) | null> {
  const all = await listTemplates(db);
  if (incomeSourceId) {
    const own = all.find((t) => t.source_id === incomeSourceId);
    if (own) return own;
    const src = await db.first<{ type: string }>('SELECT type FROM income_sources WHERE id=?', [incomeSourceId]);
    const kind = src ? (SALARY_TYPES.includes(src.type) ? 'salary' : 'freelance') : null;
    const byKind = all.find((t) => !t.source_id && t.source_kind === kind && t.is_default) ?? all.find((t) => !t.source_id && t.source_kind === kind);
    if (byKind) return byKind;
  }
  return all.find((t) => !t.source_id && (t.source_kind ?? 'any') === 'any' && t.is_default) ?? null;
}

export interface SuggestedItem {
  categoryId: string;
  amount: number;
  mode: 'percent' | 'fixed';
  value: number;
  /** Fixed amounts in another currency cannot be applied without a conversion: skipped. */
  skipped?: 'currency_mismatch';
}

/** Turns a template into concrete amounts for a received payment. Percentages round down; the remainder stays unallocated. */
export function suggestAllocation(items: Pick<TemplateItem, 'category_id' | 'mode' | 'value' | 'currency'>[], amount: number, currency: string) {
  const out: SuggestedItem[] = [];
  let total = 0;
  for (const it of items) {
    if (it.mode === 'fixed' && it.currency !== currency) {
      out.push({ categoryId: it.category_id, amount: 0, mode: it.mode, value: it.value, skipped: 'currency_mismatch' });
      continue;
    }
    let a = it.mode === 'percent' ? Math.floor((amount * it.value) / 10000) : it.value;
    a = Math.max(0, Math.min(a, amount - total)); // never suggest beyond what was received
    total += a;
    out.push({ categoryId: it.category_id, amount: a, mode: it.mode, value: it.value });
  }
  return { items: out, total, unallocated: amount - total };
}

/** Applies several allocations for one income atomically (all or nothing). */
export async function applyAllocations(
  db: Db,
  incomeTxId: string,
  items: { categoryId: string; amount: number; receivedAmount?: number | null }[],
  date: string,
): Promise<Allocation[]> {
  return db.transaction(async () => {
    const inc = await getTransaction(db, incomeTxId);
    if (!inc || inc.type !== 'income') fail('income_not_found');
    const wanted = items.filter((i) => i.amount > 0);
    const sumWanted = wanted.reduce((s, i) => s + i.amount, 0);
    const unallocated = inc.amount - (await allocatedFromIncome(db, incomeTxId));
    if (sumWanted > unallocated) fail('allocation_exceeds_income', { unallocated });
    const out: Allocation[] = [];
    for (const i of wanted) out.push(await allocate(db, { incomeTxId, categoryId: i.categoryId, amount: i.amount, receivedAmount: i.receivedAmount ?? null, date }));
    return out;
  });
}
