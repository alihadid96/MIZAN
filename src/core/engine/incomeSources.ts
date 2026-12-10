/**
 * Income sources (jobs, freelance, …), salary history and freelance projects.
 * Expected amounts are planning data only: they never touch balances.
 * Actual income = income transactions linked to a source/project/milestone.
 */
import { z } from 'zod';
import type { Db } from '../db/types';
import { convert, isValidCurrency } from '../money';
import { daysInMonth, isValidDate, nowIso, parseDate, uuid } from '../util';
import { audit, fail } from './base';
import { getRate } from './fx';
import { createTransaction, type Transaction } from './transactions';

export const SOURCE_TYPES = ['employment', 'second_employment', 'freelance', 'project', 'consulting', 'business', 'investment', 'bonus', 'gift', 'other'] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];
export const FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'irregular', 'once'] as const;
export const EMPLOYMENT_TYPES: SourceType[] = ['employment', 'second_employment'];
export const FREELANCE_TYPES: SourceType[] = ['freelance', 'project', 'consulting'];

export interface IncomeSource {
  id: string;
  name: string;
  type: SourceType;
  payer: string | null;
  currency: string;
  expected_amount: number | null;
  frequency: (typeof FREQUENCIES)[number];
  payment_day: number | null;
  wallet_id: string | null;
  start_date: string;
  end_date: string | null;
  description: string | null;
  notes: string | null;
  active: number;
  created_at: string;
  updated_at: string;
}

const dateStr = z.string().refine(isValidDate, 'invalid_date');
export const SourceInput = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(SOURCE_TYPES),
  payer: z.string().trim().max(120).nullish(),
  currency: z.string().refine(isValidCurrency, 'invalid_currency'),
  expectedAmount: z.number().int().positive().nullish(),
  frequency: z.enum(FREQUENCIES).default('monthly'),
  paymentDay: z.number().int().min(1).max(31).nullish(),
  walletId: z.string().nullish(),
  startDate: dateStr,
  endDate: dateStr.nullish(),
  description: z.string().max(500).nullish(),
  notes: z.string().max(1000).nullish(),
  active: z.boolean().default(true),
});
export type SourceInput = z.input<typeof SourceInput>;

export async function createIncomeSource(db: Db, input: SourceInput): Promise<IncomeSource> {
  const v = SourceInput.parse(input);
  if (v.endDate && v.endDate < v.startDate) fail('end_before_start');
  return db.transaction(async () => {
    const id = uuid();
    const now = nowIso();
    await db.run(
      `INSERT INTO income_sources (id,name,type,payer,currency,expected_amount,frequency,payment_day,wallet_id,start_date,end_date,description,notes,active,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id, v.name, v.type, v.payer ?? null, v.currency, v.expectedAmount ?? null, v.frequency, v.paymentDay ?? null, v.walletId ?? null,
        v.startDate, v.endDate ?? null, v.description ?? null, v.notes ?? null, v.active ? 1 : 0, now, now,
      ],
    );
    if (v.expectedAmount && EMPLOYMENT_TYPES.includes(v.type)) {
      await db.run('INSERT INTO salary_history (id,source_id,amount,effective_from,created_at) VALUES (?,?,?,?,?)', [uuid(), id, v.expectedAmount, v.startDate, now]);
    }
    const s = (await getIncomeSource(db, id))!;
    await audit(db, 'create', 'income_source', id, null, s);
    return s;
  });
}

export async function updateIncomeSource(db: Db, id: string, input: SourceInput): Promise<IncomeSource> {
  const v = SourceInput.parse(input);
  if (v.endDate && v.endDate < v.startDate) fail('end_before_start');
  return db.transaction(async () => {
    const before = await getIncomeSource(db, id);
    if (!before) fail('income_source_not_found');
    await db.run(
      `UPDATE income_sources SET name=?, type=?, payer=?, currency=?, expected_amount=?, frequency=?, payment_day=?, wallet_id=?, start_date=?,
         end_date=?, description=?, notes=?, active=?, updated_at=? WHERE id=?`,
      [
        v.name, v.type, v.payer ?? null, v.currency, v.expectedAmount ?? null, v.frequency, v.paymentDay ?? null, v.walletId ?? null,
        v.startDate, v.endDate ?? null, v.description ?? null, v.notes ?? null, v.active ? 1 : 0, nowIso(), id,
      ],
    );
    const after = (await getIncomeSource(db, id))!;
    await audit(db, 'update', 'income_source', id, before, after);
    return after;
  });
}

/** Sources with payments are archived (deactivated) rather than deleted, to keep history intact. */
export async function deleteIncomeSource(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const before = await getIncomeSource(db, id);
    if (!before) fail('income_source_not_found');
    if (await db.first('SELECT 1 FROM transactions WHERE income_source_id=?', [id])) fail('income_source_has_payments');
    if (await db.first('SELECT 1 FROM projects WHERE source_id=?', [id])) fail('income_source_has_projects');
    await db.run('DELETE FROM income_sources WHERE id=?', [id]);
    await audit(db, 'delete', 'income_source', id, before, null);
  });
}

export function getIncomeSource(db: Db, id: string): Promise<IncomeSource | null> {
  return db.first<IncomeSource>('SELECT * FROM income_sources WHERE id=?', [id]);
}

export function listIncomeSources(db: Db, includeInactive = true): Promise<IncomeSource[]> {
  return db.all<IncomeSource>(`SELECT * FROM income_sources ${includeInactive ? '' : 'WHERE active=1'} ORDER BY active DESC, name`);
}

// ---- Salary history ---------------------------------------------------------

export interface SalaryEntry {
  id: string;
  source_id: string;
  amount: number;
  effective_from: string;
  note: string | null;
  created_at: string;
}

export async function setSalary(db: Db, sourceId: string, amount: number, effectiveFrom: string, note?: string): Promise<void> {
  if (!Number.isSafeInteger(amount) || amount <= 0) fail('amount_must_be_positive');
  if (!isValidDate(effectiveFrom)) fail('invalid_date');
  await db.transaction(async () => {
    const s = await getIncomeSource(db, sourceId);
    if (!s) fail('income_source_not_found');
    await db.run(
      `INSERT INTO salary_history (id,source_id,amount,effective_from,note,created_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(source_id, effective_from) DO UPDATE SET amount=excluded.amount, note=excluded.note`,
      [uuid(), sourceId, amount, effectiveFrom, note ?? null, nowIso()],
    );
    // Keep the source's current expected amount in sync with the latest salary.
    const latest = await db.first<{ amount: number }>('SELECT amount FROM salary_history WHERE source_id=? ORDER BY effective_from DESC LIMIT 1', [sourceId]);
    await db.run('UPDATE income_sources SET expected_amount=?, updated_at=? WHERE id=?', [latest!.amount, nowIso(), sourceId]);
    await audit(db, 'update', 'salary_history', sourceId, { expected_amount: s.expected_amount }, { amount, effectiveFrom });
  });
}

export function salaryHistory(db: Db, sourceId: string): Promise<SalaryEntry[]> {
  return db.all<SalaryEntry>('SELECT * FROM salary_history WHERE source_id=? ORDER BY effective_from DESC', [sourceId]);
}

export async function deleteSalaryEntry(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const e = await db.first<SalaryEntry>('SELECT * FROM salary_history WHERE id=?', [id]);
    if (!e) fail('not_found');
    await db.run('DELETE FROM salary_history WHERE id=?', [id]);
    await audit(db, 'delete', 'salary_history', e.source_id, e, null);
  });
}

async function amountOn(db: Db, s: IncomeSource, date: string): Promise<number | null> {
  const h = await db.first<{ amount: number }>('SELECT amount FROM salary_history WHERE source_id=? AND effective_from<=? ORDER BY effective_from DESC LIMIT 1', [s.id, date]);
  return h?.amount ?? s.expected_amount;
}

export interface ExpectedPayment {
  sourceId: string;
  name: string;
  date: string;
  amount: number;
  currency: string;
}

/** Expected (NOT received) payments of a source within a calendar month "YYYY-MM". */
export async function expectedPayments(db: Db, s: IncomeSource, month: string): Promise<ExpectedPayment[]> {
  if (!s.active) return [];
  const first = `${month}-01`;
  const [y, m] = month.split('-').map(Number);
  const last = `${month}-${String(daysInMonth(y, m - 1)).padStart(2, '0')}`;
  if (s.start_date > last || (s.end_date && s.end_date < first)) return [];
  const inRange = (d: string) => d >= first && d <= last && d >= s.start_date && (!s.end_date || d <= s.end_date);
  const dates: string[] = [];
  const day = s.payment_day ?? parseDate(s.start_date).getDate();
  const clampDay = `${month}-${String(Math.min(day, daysInMonth(y, m - 1))).padStart(2, '0')}`;
  switch (s.frequency) {
    case 'monthly':
      dates.push(clampDay);
      break;
    case 'quarterly':
    case 'yearly': {
      const step = s.frequency === 'quarterly' ? 3 : 12;
      const [sy, sm] = s.start_date.split('-').map(Number);
      const diff = (y - sy) * 12 + (m - sm);
      if (diff >= 0 && diff % step === 0) dates.push(clampDay);
      break;
    }
    case 'weekly':
    case 'biweekly': {
      const step = s.frequency === 'weekly' ? 7 : 14;
      let d = parseDate(s.start_date);
      for (let i = 0; i < 2000 && d <= parseDate(last); i++) {
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (iso >= first) dates.push(iso);
        d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + step);
      }
      break;
    }
    case 'once':
      dates.push(s.start_date);
      break;
    case 'irregular':
      return [];
  }
  const out: ExpectedPayment[] = [];
  for (const d of dates.filter(inRange)) {
    const a = await amountOn(db, s, d);
    if (a) out.push({ sourceId: s.id, name: s.name, date: d, amount: a, currency: s.currency });
  }
  return out;
}

// ---- Projects & milestones --------------------------------------------------

export interface Project {
  id: string;
  source_id: string;
  name: string;
  client: string | null;
  currency: string;
  agreed_amount: number;
  start_date: string;
  end_date: string | null;
  status: 'active' | 'on_hold' | 'completed' | 'cancelled';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Milestone {
  id: string;
  project_id: string;
  name: string;
  amount: number;
  due_date: string | null;
  sort_order: number;
  created_at: string;
}

export const ProjectInput = z.object({
  sourceId: z.string(),
  name: z.string().trim().min(1).max(80),
  client: z.string().trim().max(120).nullish(),
  currency: z.string().refine(isValidCurrency, 'invalid_currency'),
  agreedAmount: z.number().int().positive(),
  startDate: dateStr,
  endDate: dateStr.nullish(),
  status: z.enum(['active', 'on_hold', 'completed', 'cancelled']).default('active'),
  notes: z.string().max(1000).nullish(),
  milestones: z.array(z.object({ name: z.string().trim().min(1).max(80), amount: z.number().int().positive(), dueDate: dateStr.nullish() })).default([]),
});
export type ProjectInput = z.input<typeof ProjectInput>;

export async function saveProject(db: Db, input: ProjectInput, id?: string): Promise<Project> {
  const v = ProjectInput.parse(input);
  const msum = v.milestones.reduce((s, m) => s + m.amount, 0);
  if (msum > v.agreedAmount) fail('milestones_exceed_agreed');
  return db.transaction(async () => {
    if (!(await getIncomeSource(db, v.sourceId))) fail('income_source_not_found');
    const before = id ? await getProject(db, id) : null;
    if (id && !before) fail('project_not_found');
    const pid = id ?? uuid();
    const now = nowIso();
    if (before) {
      await db.run('UPDATE projects SET source_id=?, name=?, client=?, currency=?, agreed_amount=?, start_date=?, end_date=?, status=?, notes=?, updated_at=? WHERE id=?', [
        v.sourceId, v.name, v.client ?? null, v.currency, v.agreedAmount, v.startDate, v.endDate ?? null, v.status, v.notes ?? null, now, pid,
      ]);
    } else {
      await db.run('INSERT INTO projects (id,source_id,name,client,currency,agreed_amount,start_date,end_date,status,notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [
        pid, v.sourceId, v.name, v.client ?? null, v.currency, v.agreedAmount, v.startDate, v.endDate ?? null, v.status, v.notes ?? null, now, now,
      ]);
    }
    // Replace milestones that have no payments; milestones with payments are kept.
    const existing = await db.all<Milestone & { paid: number }>(
      'SELECT m.*, (SELECT COUNT(*) FROM transactions t WHERE t.milestone_id=m.id) paid FROM project_payments m WHERE project_id=?',
      [pid],
    );
    for (const m of existing) if (!m.paid) await db.run('DELETE FROM project_payments WHERE id=?', [m.id]);
    const kept = existing.filter((m) => m.paid).map((m) => m.name);
    let i = existing.length;
    for (const m of v.milestones) {
      if (kept.includes(m.name)) continue;
      await db.run('INSERT INTO project_payments (id,project_id,name,amount,due_date,sort_order,created_at) VALUES (?,?,?,?,?,?,?)', [uuid(), pid, m.name, m.amount, m.dueDate ?? null, i++, now]);
    }
    const after = (await getProject(db, pid))!;
    await audit(db, before ? 'update' : 'create', 'project', pid, before, { ...after, milestones: v.milestones });
    return after;
  });
}

export async function deleteProject(db: Db, id: string): Promise<void> {
  await db.transaction(async () => {
    const p = await getProject(db, id);
    if (!p) fail('project_not_found');
    if (await db.first('SELECT 1 FROM transactions WHERE project_id=?', [id])) fail('project_has_payments');
    await db.run('DELETE FROM projects WHERE id=?', [id]);
    await audit(db, 'delete', 'project', id, p, null);
  });
}

export function getProject(db: Db, id: string): Promise<Project | null> {
  return db.first<Project>('SELECT * FROM projects WHERE id=?', [id]);
}

export function listProjects(db: Db, sourceId?: string): Promise<Project[]> {
  return sourceId
    ? db.all<Project>("SELECT * FROM projects WHERE source_id=? ORDER BY status='active' DESC, start_date DESC", [sourceId])
    : db.all<Project>("SELECT * FROM projects ORDER BY status='active' DESC, start_date DESC");
}

export interface ProjectStatus {
  project: Project;
  received: number; // in project currency
  outstanding: number;
  ratio: number;
  /** Payments in other currencies lacking a rate (not included in `received`). */
  unconverted: Record<string, number>;
  milestones: (Milestone & { received: number; remaining: number })[];
}

export async function projectStatus(db: Db, p: Project): Promise<ProjectStatus> {
  const pays = await db.all<{ amount: number; currency: string; date: string; milestone_id: string | null }>(
    "SELECT amount, currency, date, milestone_id FROM transactions WHERE type='income' AND project_id=?",
    [p.id],
  );
  let received = 0;
  const unconverted: Record<string, number> = {};
  const byMs = new Map<string, number>();
  for (const x of pays) {
    let v: number | null = x.amount;
    if (x.currency !== p.currency) {
      const r = await getRate(db, x.currency, p.currency, x.date);
      v = r ? convert(x.amount, x.currency, p.currency, r) : null;
    }
    if (v == null) {
      unconverted[x.currency] = (unconverted[x.currency] ?? 0) + x.amount;
      continue;
    }
    received += v;
    if (x.milestone_id) byMs.set(x.milestone_id, (byMs.get(x.milestone_id) ?? 0) + v);
  }
  const ms = await db.all<Milestone>('SELECT * FROM project_payments WHERE project_id=? ORDER BY sort_order, due_date', [p.id]);
  return {
    project: p,
    received,
    outstanding: p.status === 'cancelled' ? 0 : Math.max(0, p.agreed_amount - received),
    ratio: Math.min(1, received / p.agreed_amount),
    unconverted,
    milestones: ms.map((m) => {
      const r = byMs.get(m.id) ?? 0;
      return { ...m, received: r, remaining: Math.max(0, m.amount - r) };
    }),
  };
}

/** Records an actual received payment (the ONLY way expected income becomes real money). */
export async function recordIncome(
  db: Db,
  input: { walletId: string; amount: number; date: string; sourceId?: string | null; projectId?: string | null; milestoneId?: string | null; categoryId?: string | null; payer?: string | null; note?: string | null },
): Promise<Transaction> {
  return createTransaction(db, {
    type: 'income', walletId: input.walletId, amount: input.amount, date: input.date, incomeSourceId: input.sourceId ?? null,
    projectId: input.projectId ?? null, milestoneId: input.milestoneId ?? null, categoryId: input.categoryId ?? null,
    payee: input.payer ?? null, note: input.note ?? null,
  });
}

export interface SourceSummary {
  source: IncomeSource;
  totalReceived: number; // in source currency (converted at payment-date rates)
  thisMonth: number;
  thisYear: number;
  payments: number;
  lastPaymentDate: string | null;
  expectedThisMonth: number;
  unconverted: Record<string, number>;
}

export async function sourceSummary(db: Db, s: IncomeSource, today: string): Promise<SourceSummary> {
  const pays = await db.all<{ amount: number; currency: string; date: string }>("SELECT amount, currency, date FROM transactions WHERE type='income' AND income_source_id=? ORDER BY date", [s.id]);
  let total = 0;
  let month = 0;
  let year = 0;
  const unconverted: Record<string, number> = {};
  for (const x of pays) {
    let v: number | null = x.amount;
    if (x.currency !== s.currency) {
      const r = await getRate(db, x.currency, s.currency, x.date);
      v = r ? convert(x.amount, x.currency, s.currency, r) : null;
    }
    if (v == null) {
      unconverted[x.currency] = (unconverted[x.currency] ?? 0) + x.amount;
      continue;
    }
    total += v;
    if (x.date.slice(0, 7) === today.slice(0, 7)) month += v;
    if (x.date.slice(0, 4) === today.slice(0, 4)) year += v;
  }
  const exp = (await expectedPayments(db, s, today.slice(0, 7))).reduce((a, e) => a + e.amount, 0);
  return {
    source: s, totalReceived: total, thisMonth: month, thisYear: year, payments: pays.length,
    lastPaymentDate: pays.length ? pays[pays.length - 1].date : null, expectedThisMonth: exp, unconverted,
  };
}

/** Monthly received totals per source for one year, for comparisons. */
export async function sourcesByMonth(db: Db, year: string) {
  return db.all<{ source_id: string | null; month: string; currency: string; total: number }>(
    `SELECT income_source_id source_id, substr(date,1,7) month, currency, SUM(amount) total FROM transactions
      WHERE type='income' AND substr(date,1,4)=? GROUP BY 1,2,3 ORDER BY 2`,
    [year],
  );
}

