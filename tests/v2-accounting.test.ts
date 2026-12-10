/**
 * MIZAN v2 accounting tests: multi-source income, allocations, savings,
 * donations, commitments, planning, insights and the v1 -> v2 migration.
 * Amounts are in minor units (USD cents).
 */
import type { Db } from '../src/core/db/types';
import { MIGRATIONS, getSchemaVersion, LATEST_SCHEMA_VERSION } from '../src/core/db/schema';
import { decryptBackup, encryptBackup, restoreSnapshot, snapshot } from '../src/core/backup/backup';
import {
  allocate, applyAllocations, availableIn, cashFlow, checkIntegrity, confirmOccurrence, createCommitment, createIncomeSource, createRule,
  createTransaction, createWallet, deleteAllocation, deleteTransaction, donationStats, expectedPayments, financialPosition, generateInsights,
  getIncomeSource, incomeAllocationStatus, incomeBySource, initDatabase, listAllocationCategories, listCategories, listCommitments, monthPlan,
  payCommitment, pendingOccurrences, periodSummary, processDueRules, projectStatus, recordDonation, recordIncome, releaseReserve,
  reserveBalances, saveProject, savePeriodTargets, saveTemplate, setRate, setSalary, sourceSummary, suggestAllocation, templateForIncome,
  updateAllocationCategory, updateSettings, updateTransaction, walletBalance, safeToSave, getRule, byCategoryIn, listTransactions,
  type AllocationCategory,
} from '../src/core/engine';
import { makeDb, makeRawDb } from './helpers';

const D = '2026-12';
const usd = (n: number) => n * 100;

let db: Db;
let cats: Record<string, AllocationCategory>;

async function setup() {
  db = await makeDb();
  await updateSettings(db, { baseCurrency: 'USD', currencies: ['USD', 'SYP', 'EUR'] });
  const cash = await createWallet(db, { name: 'Bank', kind: 'bank', currency: 'USD' });
  const savings = await createWallet(db, { name: 'Savings', kind: 'savings', currency: 'USD', targetAmount: usd(5000) });
  const emergency = await createWallet(db, { name: 'Emergency', kind: 'savings', currency: 'USD' });
  const list = await listAllocationCategories(db);
  cats = Object.fromEntries(list.map((c) => [c.name, c]));
  cats['Personal Savings'] = await updateAllocationCategory(db, cats['Personal Savings'].id, {
    name: 'Personal Savings', kind: 'savings', walletId: savings.id,
  });
  cats['Emergency Fund'] = await updateAllocationCategory(db, cats['Emergency Fund'].id, { name: 'Emergency Fund', kind: 'savings', walletId: emergency.id });
  const exp = await listCategories(db, 'expense');
  const cat = (n: string) => exp.find((c) => c.name === n)!.id;
  const jobA = await createIncomeSource(db, { name: 'Job A', type: 'employment', currency: 'USD', expectedAmount: usd(1200), paymentDay: 25, startDate: '2026-01-01', walletId: cash.id });
  const jobB = await createIncomeSource(db, { name: 'Job B', type: 'second_employment', currency: 'USD', expectedAmount: usd(500), paymentDay: 1, startDate: '2026-01-01' });
  const free = await createIncomeSource(db, { name: 'Freelance', type: 'freelance', currency: 'USD', frequency: 'irregular', startDate: '2026-01-01' });
  return { cash, savings, emergency, jobA, jobB, free, rent: cat('Rent & housing'), food: cat('Food & groceries'), charity: cat('Charity'), other: cat('Other expenses') };
}

describe('Scenario 1 — multiple sources, savings, donation, expenses', () => {
  test('balances, savings, donations, expenses and assets are exact', async () => {
    const s = await setup();
    const a = await recordIncome(db, { walletId: s.cash.id, amount: usd(1200), date: '2026-12-01', sourceId: s.jobA.id });
    await recordIncome(db, { walletId: s.cash.id, amount: usd(500), date: '2026-12-01', sourceId: s.jobB.id });
    await recordIncome(db, { walletId: s.cash.id, amount: usd(800), date: '2026-12-02', sourceId: s.free.id });
    await allocate(db, { incomeTxId: a.id, categoryId: cats['Personal Savings'].id, amount: usd(500), date: '2026-12-02' });
    await recordDonation(db, { walletId: s.cash.id, amount: usd(100), date: '2026-12-03', recipient: 'Orphanage', donationType: 'charity' });
    await createTransaction(db, { type: 'expense', walletId: s.cash.id, amount: usd(400), categoryId: s.rent, date: '2026-12-03' });
    await createTransaction(db, { type: 'expense', walletId: s.cash.id, amount: usd(300), categoryId: s.other, date: '2026-12-04' });

    const sum = await periodSummary(db, `${D}-01`, `${D}-31`, 'USD');
    expect(sum.income).toBe(usd(2500));
    expect(sum.expenses).toBe(usd(800)); // donation included once
    expect(sum.donations).toBe(usd(100));
    expect(sum.savedNet).toBe(usd(500));
    expect(sum.netCashFlow).toBe(usd(1700));

    const pos = await financialPosition(db, 'USD', `${D}-31`);
    expect(pos.available).toBe(usd(1200));
    expect(pos.cashBank).toBe(usd(1200));
    expect(pos.savings).toBe(usd(500));
    expect(pos.totalAssets).toBe(usd(1700)); // savings not double-counted
    expect(pos.netWorth).toBe(usd(1700));

    const src = await incomeBySource(db, `${D}-01`, `${D}-31`, 'USD');
    expect(Object.fromEntries(src.items.map((i) => [i.name, i.total]))).toEqual({ 'Job A': usd(1200), Freelance: usd(800), 'Job B': usd(500) });
    expect((await checkIntegrity(db)).ok).toBe(true);
  });
});

describe('Scenario 2 — receive, allocate, reserve, pay', () => {
  test('savings 200, reserved 300, donation 100, expenses 200, available 200', async () => {
    const s = await setup();
    const inc = await recordIncome(db, { walletId: s.cash.id, amount: usd(1000), date: '2026-12-01', sourceId: s.jobA.id });
    await allocate(db, { incomeTxId: inc.id, categoryId: cats['Personal Savings'].id, amount: usd(200), date: '2026-12-01' });
    await allocate(db, { incomeTxId: inc.id, categoryId: cats['Rent'].id, amount: usd(300), date: '2026-12-01' });
    await recordDonation(db, { walletId: s.cash.id, amount: usd(100), date: '2026-12-02', donationType: 'general' });
    await createTransaction(db, { type: 'expense', walletId: s.cash.id, amount: usd(200), categoryId: s.food, date: '2026-12-02' });

    const pos = await financialPosition(db, 'USD', `${D}-31`);
    expect(pos.savings).toBe(usd(200));
    expect(pos.reserved).toBe(usd(300));
    expect(pos.available).toBe(usd(200));
    const sum = await periodSummary(db, `${D}-01`, `${D}-31`, 'USD');
    expect(sum.donations).toBe(usd(100));
    expect(sum.expenses - sum.donations).toBe(usd(200));
    expect(sum.expenses).toBe(usd(300)); // allocation & reserve are NOT expenses
    const st = await incomeAllocationStatus(db, inc.id);
    expect(st.allocated).toBe(usd(500));
    expect(st.unallocated).toBe(usd(500));

    // Paying rent from the reserve consumes it; available does not move.
    await createTransaction(db, { type: 'expense', walletId: s.cash.id, amount: usd(300), categoryId: s.rent, reserveCategoryId: cats['Rent'].id, date: '2026-12-05' });
    const pos2 = await financialPosition(db, 'USD', `${D}-31`);
    expect(pos2.reserved).toBe(0);
    expect(pos2.available).toBe(usd(200));
  });
});

describe('Scenario 3 — partial freelance payment', () => {
  test('only received money counts; outstanding tracked', async () => {
    const s = await setup();
    const p = await saveProject(db, {
      sourceId: s.free.id, name: 'Website', client: 'ACME', currency: 'USD', agreedAmount: usd(1000), startDate: '2026-11-01',
      milestones: [{ name: 'Deposit', amount: usd(500), dueDate: '2026-11-15' }, { name: 'Final', amount: usd(500), dueDate: '2026-12-20' }],
    });
    const before = await financialPosition(db, 'USD', `${D}-31`);
    const st0 = await projectStatus(db, p);
    await recordIncome(db, { walletId: s.cash.id, amount: usd(500), date: '2026-12-05', milestoneId: st0.milestones[0].id });
    const st = await projectStatus(db, p);
    expect(st.received).toBe(usd(500));
    expect(st.outstanding).toBe(usd(500));
    expect(st.milestones[0].remaining).toBe(0);
    expect(st.milestones[1].remaining).toBe(usd(500));
    const after = await financialPosition(db, 'USD', `${D}-31`);
    expect(after.available - before.available).toBe(usd(500));
    // The payment was linked to the source via the milestone automatically.
    expect((await listTransactions(db, { incomeSourceId: s.free.id })).length).toBe(1);
    // Expected income is never available cash: the plan shows the remaining milestone as expected only.
    const plan = await monthPlan(db, D, 'USD');
    expect(plan.expectedIncome.find((i) => i.name.includes('Final'))?.amount).toBe(usd(500));
    expect(plan.actual.income).toBe(usd(500));
  });
});

describe('allocation rules', () => {
  test('cannot allocate more than received or more than available', async () => {
    const s = await setup();
    const inc = await recordIncome(db, { walletId: s.cash.id, amount: usd(100), date: '2026-12-01' });
    await expect(allocate(db, { incomeTxId: inc.id, categoryId: cats['Rent'].id, amount: usd(101), date: '2026-12-01' })).rejects.toThrow('allocation_exceeds_income');
    await expect(allocate(db, { categoryId: cats['Rent'].id, currency: 'USD', amount: usd(150), date: '2026-12-01' })).rejects.toThrow('allocation_exceeds_available');
    await expect(
      applyAllocations(db, inc.id, [{ categoryId: cats['Rent'].id, amount: usd(60) }, { categoryId: cats['Bills'].id, amount: usd(50) }], '2026-12-01'),
    ).rejects.toThrow('allocation_exceeds_income');
    expect((await reserveBalances(db)).length).toBe(0); // atomic: nothing applied
  });

  test('savings allocation requires a savings wallet; templates suggest exact amounts', async () => {
    const s = await setup();
    await expect(allocate(db, { categoryId: cats['Investments'].id, walletId: s.cash.id, amount: 1, date: '2026-12-01' })).rejects.toThrow('allocation_needs_wallet');
    await saveTemplate(db, {
      name: 'Salary split', sourceKind: 'salary', isDefault: true,
      items: [
        { categoryId: cats['Personal Savings'].id, mode: 'percent', value: 2000 },
        { categoryId: cats['Donations & Charity'].id, mode: 'percent', value: 1000 },
        { categoryId: cats['Bills'].id, mode: 'percent', value: 3000 },
        { categoryId: cats['Emergency Fund'].id, mode: 'percent', value: 1000 },
      ],
    });
    const t = await templateForIncome(db, s.jobA.id);
    expect(t?.name).toBe('Salary split');
    const sug = suggestAllocation(t!.items, usd(1500), 'USD');
    expect(sug.items.map((i) => i.amount)).toEqual([usd(300), usd(150), usd(450), usd(150)]);
    expect(sug.unallocated).toBe(usd(450)); // 30% stays available
    const inc = await recordIncome(db, { walletId: s.cash.id, amount: usd(1500), date: '2026-12-01', sourceId: s.jobA.id });
    await applyAllocations(db, inc.id, sug.items, '2026-12-01');
    const pos = await financialPosition(db, 'USD', `${D}-31`);
    expect(pos.savings).toBe(usd(450));
    expect(pos.reserved).toBe(usd(600));
    expect(pos.available).toBe(usd(450));
    expect(await availableIn(db, 'USD')).toBe(usd(450));
    await expect(saveTemplate(db, { name: 'bad', items: [{ categoryId: cats['Rent'].id, mode: 'percent', value: 10001 }] })).rejects.toThrow();
  });

  test('release and undo allocations', async () => {
    const s = await setup();
    const inc = await recordIncome(db, { walletId: s.cash.id, amount: usd(1000), date: '2026-12-01' });
    const sv = await allocate(db, { incomeTxId: inc.id, categoryId: cats['Personal Savings'].id, amount: usd(300), date: '2026-12-01' });
    await allocate(db, { incomeTxId: inc.id, categoryId: cats['Rent'].id, amount: usd(200), date: '2026-12-01' });
    await releaseReserve(db, cats['Rent'].id, 'USD', usd(50), '2026-12-02');
    await expect(releaseReserve(db, cats['Rent'].id, 'USD', usd(500), '2026-12-02')).rejects.toThrow('release_exceeds_reserved');
    expect((await financialPosition(db, 'USD', `${D}-31`)).reserved).toBe(usd(150));
    // The savings transfer can only be undone through its allocation.
    await expect(deleteTransaction(db, sv.transfer_tx_id!)).rejects.toThrow('edit_via_allocation');
    await deleteAllocation(db, sv.id);
    expect(await walletBalance(db, s.savings.id)).toBe(0);
    expect(await walletBalance(db, s.cash.id)).toBe(usd(1000));
    // Income cannot be reduced below what was allocated from it.
    await expect(updateTransaction(db, inc.id, { type: 'income', walletId: s.cash.id, amount: usd(100), date: '2026-12-01' })).rejects.toThrow('allocations_exceed_income');
  });
});

describe('savings', () => {
  test('withdrawals and transfers between savings accounts; growth not double-counted', async () => {
    const s = await setup();
    await recordIncome(db, { walletId: s.cash.id, amount: usd(1000), date: '2026-12-01' });
    await createTransaction(db, { type: 'transfer', walletId: s.cash.id, toWalletId: s.savings.id, amount: usd(600), date: '2026-12-02' });
    await createTransaction(db, { type: 'transfer', walletId: s.savings.id, toWalletId: s.emergency.id, amount: usd(200), date: '2026-12-03' });
    await createTransaction(db, { type: 'transfer', walletId: s.savings.id, toWalletId: s.cash.id, amount: usd(100), date: '2026-12-04' });
    const sum = await periodSummary(db, `${D}-01`, `${D}-31`, 'USD');
    expect(sum.savedNet).toBe(usd(500)); // 600 in − 100 out; 200 savings→savings is neutral
    expect(sum.income).toBe(usd(1000));
    expect(sum.expenses).toBe(0);
    const pos = await financialPosition(db, 'USD', `${D}-31`);
    expect(pos.savings).toBe(usd(500));
    expect(pos.totalAssets).toBe(usd(1000));
  });
});

describe('expenses, refunds, commitments', () => {
  test('refund reduces expenses and is never income', async () => {
    const s = await setup();
    await recordIncome(db, { walletId: s.cash.id, amount: usd(100), date: '2026-12-01' });
    const e = await createTransaction(db, { type: 'expense', walletId: s.cash.id, amount: usd(40), categoryId: s.food, date: '2026-12-02', payee: 'Shop', essential: true });
    await createTransaction(db, { type: 'refund', walletId: s.cash.id, amount: usd(15), refundOf: e.id, date: '2026-12-03' });
    const cf = await cashFlow(db, `${D}-01`, `${D}-31`);
    expect(cf.income).toEqual({ USD: usd(100) });
    expect(cf.expense).toEqual({ USD: usd(25) });
    expect(await walletBalance(db, s.cash.id)).toBe(usd(75));
    const bc = await byCategoryIn(db, 'expense', `${D}-01`, `${D}-31`, 'USD');
    expect(bc[0].converted.total).toBe(usd(25));
    expect((await periodSummary(db, `${D}-01`, `${D}-31`, 'USD')).essentialExpenses).toBe(usd(40));
  });

  test('unpaid bills are not expenses; partial payments supported', async () => {
    const s = await setup();
    await recordIncome(db, { walletId: s.cash.id, amount: usd(1000), date: '2026-12-01' });
    const c = await createCommitment(db, { name: 'Electricity', categoryId: s.rent, amount: usd(120), currency: 'USD', dueDate: '2026-12-15' });
    expect((await periodSummary(db, `${D}-01`, `${D}-31`, 'USD')).expenses).toBe(0);
    await payCommitment(db, c.id, s.cash.id, usd(50), '2026-12-10');
    let list = await listCommitments(db, {}, '2026-12-20');
    expect(list[0].paid).toBe(usd(50));
    expect(list[0].remaining).toBe(usd(70));
    expect(list[0].status).toBe('open');
    expect(list[0].overdue).toBe(true);
    await expect(payCommitment(db, c.id, s.cash.id, usd(80), '2026-12-11')).rejects.toThrow('payment_exceeds_remaining');
    await payCommitment(db, c.id, s.cash.id, usd(70), '2026-12-11');
    list = await listCommitments(db);
    expect(list[0].status).toBe('paid');
    expect((await periodSummary(db, `${D}-01`, `${D}-31`, 'USD')).expenses).toBe(usd(120));
    // safe-to-save subtracts open commitments that reserves don't already cover
    await createCommitment(db, { name: 'Rent', amount: usd(300), currency: 'USD', dueDate: '2026-12-28' });
    expect((await safeToSave(db, 'USD', '2026-12-20')).amount).toBe(usd(1000 - 120 - 300));
  });

  test('recurring bills become commitments; recurring income waits for confirmation', async () => {
    const s = await setup();
    await createRule(db, { type: 'expense', walletId: s.cash.id, amount: usd(50), frequency: 'monthly', startDate: '2026-11-05', note: 'Internet' });
    const inc = await createRule(db, { type: 'income', walletId: s.cash.id, amount: usd(1200), frequency: 'monthly', startDate: '2026-11-25', incomeSourceId: s.jobA.id });
    const r = await processDueRules(db, '2026-12-10');
    expect(r.posted).toBe(0);
    expect(r.commitments).toBe(2);
    expect((await cashFlow(db, '2026-11-01', '2026-12-31')).expense).toEqual({});
    const pend = await pendingOccurrences(db, '2026-12-10');
    expect(pend.map((p) => p.date)).toEqual(['2026-11-25']);
    expect((await financialPosition(db, 'USD', '2026-12-10')).available).toBe(0); // expected salary is not cash
    await confirmOccurrence(db, inc.id, '2026-11-25', { amount: usd(1150) });
    expect((await getRule(db, inc.id))!.next_date).toBe('2026-12-25');
    expect((await financialPosition(db, 'USD', '2026-12-10')).available).toBe(usd(1150));
    expect((await listTransactions(db, { incomeSourceId: s.jobA.id }))[0].amount).toBe(usd(1150));
  });
});

describe('income sources', () => {
  test('salary history drives expected amounts; summary separates expected and received', async () => {
    const s = await setup();
    await setSalary(db, s.jobA.id, usd(1400), '2026-12-01', 'raise');
    const src = (await getIncomeSource(db, s.jobA.id))!;
    expect(src.expected_amount).toBe(usd(1400));
    expect((await expectedPayments(db, src, '2026-11'))[0].amount).toBe(usd(1200));
    expect((await expectedPayments(db, src, '2026-12'))[0]).toMatchObject({ amount: usd(1400), date: '2026-12-25' });
    await recordIncome(db, { walletId: s.cash.id, amount: usd(1400), date: '2026-12-25', sourceId: s.jobA.id });
    const sum = await sourceSummary(db, src, '2026-12-26');
    expect(sum.thisMonth).toBe(usd(1400));
    expect(sum.expectedThisMonth).toBe(usd(1400));
  });
});

describe('multi-currency & history', () => {
  test('each transaction converts at its own date rate; missing rates are reported', async () => {
    const s = await setup();
    const syp = await createWallet(db, { name: 'Cash SYP', kind: 'cash', currency: 'SYP' });
    await setRate(db, 'USD', 'SYP', '11000', '2026-11-01');
    await recordIncome(db, { walletId: syp.id, amount: 11_000_000_00, date: '2026-11-10' }); // = $1000 at 11000
    await setRate(db, 'USD', 'SYP', '13000', '2026-12-01');
    await recordIncome(db, { walletId: syp.id, amount: 13_000_000_00, date: '2026-12-10' }); // = $1000 at 13000
    const sum = await periodSummary(db, '2026-11-01', '2026-12-31', 'USD');
    expect(sum.income).toBe(usd(2000)); // NOT 2,400,000/13000
    const txs = await listTransactions(db, { walletId: syp.id });
    expect(txs.map((t) => [t.rate_to_base, t.base_currency])).toEqual([[expect.stringMatching(/^0\.0000769/), 'USD'], [expect.stringMatching(/^0\.0000909/), 'USD']]);
    const eur = await createWallet(db, { name: 'EUR', kind: 'cash', currency: 'EUR' });
    await recordIncome(db, { walletId: eur.id, amount: 5000, date: '2026-12-11' });
    const sum2 = await periodSummary(db, '2026-12-01', '2026-12-31', 'USD');
    expect(sum2.missing).toEqual(['EUR']);
    expect(sum2.income).toBe(usd(1000));
    void s;
  });
});

describe('donations, planning, insights', () => {
  test('donation stats by recipient and type; plan vs actual; insights from real data only', async () => {
    const s = await setup();
    expect(await generateInsights(db, '2026-12-20', 'USD')).toEqual([]);
    await recordIncome(db, { walletId: s.cash.id, amount: usd(1200), date: '2026-12-01', sourceId: s.jobA.id });
    await recordIncome(db, { walletId: s.cash.id, amount: usd(800), date: '2026-12-02', sourceId: s.free.id });
    await recordDonation(db, { walletId: s.cash.id, amount: usd(60), date: '2026-12-03', recipient: 'Mosque', donationType: 'religious' });
    await recordDonation(db, { walletId: s.cash.id, amount: usd(40), date: '2026-12-04', recipient: 'Mosque', donationType: 'religious' });
    await createTransaction(db, { type: 'expense', walletId: s.cash.id, amount: usd(20), categoryId: s.charity, date: '2026-12-05' });
    const ds = await donationStats(db, `${D}-01`, `${D}-31`, 'USD');
    expect(ds.total).toBe(usd(120));
    expect(ds.byRecipient[0]).toEqual({ recipient: 'Mosque', total: usd(100), count: 2 });

    await savePeriodTargets(db, { month: D, currency: 'USD', savingsTarget: usd(400), donationTarget: usd(100) });
    const plan = await monthPlan(db, D, 'USD');
    expect(plan.expectedIncome.filter((i) => i.kind === 'salary').map((i) => i.amount)).toEqual([usd(1200), usd(500)]);
    expect(plan.comparison.income).toEqual({ expected: usd(1700), actual: usd(2000), diff: usd(300) });
    expect(plan.comparison.donations).toEqual({ expected: usd(100), actual: usd(120), diff: usd(20) });

    const ins = await generateInsights(db, '2026-12-20', 'USD');
    const keys = ins.map((i) => i.key);
    expect(keys).toEqual(expect.arrayContaining(['ins_total_income', 'ins_top_source', 'ins_donated', 'ins_freelance_share', 'ins_unallocated']));
    expect(ins.find((i) => i.key === 'ins_total_income')!.vars.a).toBe(usd(2000));
    expect(ins.find((i) => i.key === 'ins_top_source')!.vars).toEqual({ n: 'Job A', p: 60 });
    expect(ins.find((i) => i.key === 'ins_freelance_share')!.vars.p).toBe(40);
  });
});

describe('migration v1 -> v2', () => {
  test('preserves all v1 data, takes a backup first, and fixes recurring rules', async () => {
    const db1 = makeRawDb();
    await db1.exec(MIGRATIONS[0].sql);
    await db1.exec('PRAGMA user_version = 1');
    const now = '2026-01-01T00:00:00.000Z';
    await db1.run("INSERT INTO wallets (id,name,kind,currency,opening_balance,created_at,updated_at) VALUES ('w1','Cash','cash','USD',1000,?,?)", [now, now]);
    await db1.run("INSERT INTO wallets (id,name,kind,currency,opening_balance,created_at,updated_at) VALUES ('w2','Box','savings','USD',0,?,?)", [now, now]);
    await db1.run("INSERT INTO categories (id,name,type,is_system,created_at) VALUES ('c1','Charity','expense',1,?)", [now]);
    await db1.run("INSERT INTO transactions (id,type,wallet_id,amount,currency,date,created_at,updated_at) VALUES ('t1','income','w1',5000,'USD','2026-05-01',?,?)", [now, now]);
    await db1.run("INSERT INTO transactions (id,type,wallet_id,amount,currency,category_id,date,created_at,updated_at) VALUES ('t2','expense','w1',700,'USD','c1','2026-05-02',?,?)", [now, now]);
    await db1.run("INSERT INTO transactions (id,type,wallet_id,amount,currency,to_wallet_id,to_amount,to_currency,date,created_at,updated_at) VALUES ('t3','transfer','w1','300','USD','w2',300,'USD','2026-05-03',?,?)", [now, now]);
    await db1.run("INSERT INTO recurring_rules (id,type,wallet_id,amount,frequency,start_date,next_date,created_at,updated_at) VALUES ('r1','expense','w1',100,'monthly','2026-06-01','2026-06-01',?,?)", [now, now]);
    await db1.run("INSERT INTO recurring_rules (id,type,wallet_id,to_wallet_id,amount,frequency,start_date,next_date,created_at,updated_at) VALUES ('r2','transfer','w1','w2',100,'monthly','2026-06-01','2026-06-01',?,?)", [now, now]);
    await db1.run(`INSERT INTO settings (key,value) VALUES ('seeded','true'),('baseCurrency','"USD"')`);

    const v1Snapshot = await snapshot(db1, '1.0.0');
    let backedUp: number | null = null;
    const r = await initDatabase(db1, { beforeUpgrade: async (from) => { backedUp = from; } });
    expect(r).toEqual({ from: 1, to: LATEST_SCHEMA_VERSION });
    expect(backedUp).toBe(1);
    expect(await getSchemaVersion(db1)).toBe(2);
    expect(await walletBalance(db1, 'w1')).toBe(1000 + 5000 - 700 - 300);
    expect(await walletBalance(db1, 'w2')).toBe(300);
    expect((await db1.all('SELECT id FROM transactions ORDER BY id')).length).toBe(3);
    const rules = await db1.all<{ id: string; auto_post: number }>('SELECT id, auto_post FROM recurring_rules ORDER BY id');
    expect(rules).toEqual([{ id: 'r1', auto_post: 0 }, { id: 'r2', auto_post: 1 }]);
    // Charity flagged as donation category -> old charity expenses count as donations.
    expect((await donationStats(db1, '2026-01-01', '2026-12-31', 'USD')).total).toBe(700);
    expect((await financialPosition(db1, 'USD', '2026-12-31')).savings).toBe(300);
    expect((await listAllocationCategories(db1)).length).toBeGreaterThan(5);
    expect((await checkIntegrity(db1)).ok).toBe(true);
    // A failing pre-upgrade backup aborts the migration.
    const db2 = makeRawDb();
    await db2.exec(MIGRATIONS[0].sql);
    await db2.exec('PRAGMA user_version = 1');
    await expect(initDatabase(db2, { beforeUpgrade: async () => { throw new Error('backup_failed'); } })).rejects.toThrow('backup_failed');
    expect(await getSchemaVersion(db2)).toBe(1);

    // A v1 backup file restores into a v2 database.
    const file = await encryptBackup(v1Snapshot, { password: 'old-backup-1' });
    const target = await makeDb();
    await restoreSnapshot(target, await decryptBackup(file, 'old-backup-1'));
    expect(await walletBalance(target, 'w1')).toBe(5000);
    expect((await target.first<{ auto_post: number }>("SELECT auto_post FROM recurring_rules WHERE id='r2'"))!.auto_post).toBe(1);
    expect((await listAllocationCategories(target)).length).toBeGreaterThan(5);
    expect((await checkIntegrity(target)).ok).toBe(true);
  });

  test('v2 backup round-trips allocations, sources and commitments', async () => {
    const s = await setup();
    const inc = await recordIncome(db, { walletId: s.cash.id, amount: usd(1000), date: '2026-12-01', sourceId: s.jobA.id });
    await allocate(db, { incomeTxId: inc.id, categoryId: cats['Personal Savings'].id, amount: usd(100), date: '2026-12-01' });
    await allocate(db, { incomeTxId: inc.id, categoryId: cats['Rent'].id, amount: usd(200), date: '2026-12-01' });
    await createCommitment(db, { name: 'Water', amount: usd(10), currency: 'USD', dueDate: '2026-12-30' });
    const file = await encryptBackup(await snapshot(db, '1.1.0'), { password: 'pw-v2-backup' });
    const target = await makeDb();
    await restoreSnapshot(target, await decryptBackup(file, 'pw-v2-backup'));
    const pos = await financialPosition(target, 'USD', '2026-12-31');
    expect([pos.savings, pos.reserved, pos.available]).toEqual([usd(100), usd(200), usd(700)]);
    expect((await listCommitments(target)).length).toBe(1);
  });
});
