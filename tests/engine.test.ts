import type { Db } from '../src/core/db/types';
import {
  budgetStatus, cashFlow, cashFlowIn, checkIntegrity, contribute, createBudget, createDebt, createGoal, createRule,
  createTransaction, createWallet, dailyLimitStatus, debtOutstanding, deleteTransaction, deleteWallet, FinanceError,
  forecast, getDebt, getRate, goalProgress, increaseDebt, listAudit, listCategories, listTransactions, netWorth,
  processDueRules, reconcileWallet, repay, setRate, updateTransaction, walletBalance, byCategoryIn, safeDailySpend,
} from '../src/core/engine';
import { getSchemaVersion, LATEST_SCHEMA_VERSION, migrate } from '../src/core/db/schema';
import { makeDb } from './helpers';

let db: Db;
beforeEach(async () => {
  db = await makeDb();
});

async function wallets() {
  const cash = await createWallet(db, { name: 'Cash SYP', kind: 'cash', currency: 'SYP', openingBalance: 100_000_00 });
  const usd = await createWallet(db, { name: 'USD', kind: 'cash', currency: 'USD', openingBalance: 500_00 });
  const bank = await createWallet(db, { name: 'Bank SYP', kind: 'bank', currency: 'SYP' });
  return { cash, usd, bank };
}
const cat = async (type: 'income' | 'expense') => (await listCategories(db, type))[0];

describe('schema & migrations', () => {
  test('migrates to latest and is idempotent', async () => {
    expect(await getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION);
    await expect(migrate(db)).resolves.toEqual({ from: LATEST_SCHEMA_VERSION, to: LATEST_SCHEMA_VERSION });
  });
  test('refuses a database from a newer app version', async () => {
    await db.exec('PRAGMA user_version = 999');
    await expect(migrate(db)).rejects.toThrow('database_newer_than_app');
  });
  test('seeds default bilingual categories once', async () => {
    const all = await listCategories(db);
    expect(all.length).toBeGreaterThan(10);
    expect(all.every((c) => c.name_ar)).toBe(true);
  });
});

describe('wallets & transactions', () => {
  test('income and expense update ledger balance', async () => {
    const { cash } = await wallets();
    await createTransaction(db, { type: 'income', walletId: cash.id, amount: 50_000_00, categoryId: (await cat('income')).id, date: '2026-12-01' });
    await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 20_000_00, categoryId: (await cat('expense')).id, date: '2026-12-02' });
    expect(await walletBalance(db, cash.id)).toBe(130_000_00);
    expect(await walletBalance(db, cash.id, '2026-12-01')).toBe(150_000_00);
  });

  test('transaction currency always equals wallet currency', async () => {
    const { usd } = await wallets();
    const t = await createTransaction(db, { type: 'expense', walletId: usd.id, amount: 100, date: '2026-12-01' });
    expect(t.currency).toBe('USD');
  });

  test('rejects category of the wrong type, zero and negative amounts, bad dates', async () => {
    const { cash } = await wallets();
    await expect(createTransaction(db, { type: 'income', walletId: cash.id, amount: 100, categoryId: (await cat('expense')).id, date: '2026-12-01' })).rejects.toThrow('category_type_mismatch');
    await expect(createTransaction(db, { type: 'income', walletId: cash.id, amount: 0, date: '2026-12-01' })).rejects.toThrow();
    await expect(createTransaction(db, { type: 'income', walletId: cash.id, amount: -5, date: '2026-12-01' })).rejects.toThrow();
    await expect(createTransaction(db, { type: 'income', walletId: cash.id, amount: 5, date: '2026-02-30' })).rejects.toThrow();
    await expect(createTransaction(db, { type: 'income', walletId: cash.id, amount: 1.5, date: '2026-12-01' })).rejects.toThrow();
  });

  test('transfers move money but are never income or expense', async () => {
    const { cash, bank } = await wallets();
    await createTransaction(db, { type: 'transfer', walletId: cash.id, toWalletId: bank.id, amount: 30_000_00, date: '2026-12-05' });
    expect(await walletBalance(db, cash.id)).toBe(70_000_00);
    expect(await walletBalance(db, bank.id)).toBe(30_000_00);
    const cf = await cashFlow(db, '2026-12-01', '2026-12-31');
    expect(cf.income).toEqual({});
    expect(cf.expense).toEqual({});
  });

  test('cross-currency transfer requires explicit received amount', async () => {
    const { cash, usd } = await wallets();
    await expect(createTransaction(db, { type: 'transfer', walletId: usd.id, toWalletId: cash.id, amount: 100_00, date: '2026-12-05' })).rejects.toThrow('transfer_needs_received_amount');
    await createTransaction(db, { type: 'transfer', walletId: usd.id, toWalletId: cash.id, amount: 100_00, toAmount: 1_300_000_00, date: '2026-12-05' });
    expect(await walletBalance(db, usd.id)).toBe(400_00);
    expect(await walletBalance(db, cash.id)).toBe(1_400_000_00);
  });

  test('transfer to same wallet is rejected', async () => {
    const { cash } = await wallets();
    await expect(createTransaction(db, { type: 'transfer', walletId: cash.id, toWalletId: cash.id, amount: 1, date: '2026-12-05' })).rejects.toThrow('transfer_same_wallet');
  });

  test('update and delete keep balances consistent and are audited', async () => {
    const { cash } = await wallets();
    const t = await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 1_000_00, date: '2026-12-01' });
    await updateTransaction(db, t.id, { type: 'expense', walletId: cash.id, amount: 2_500_00, date: '2026-12-01', note: 'fixed' });
    expect(await walletBalance(db, cash.id)).toBe(97_500_00);
    await deleteTransaction(db, t.id);
    expect(await walletBalance(db, cash.id)).toBe(100_000_00);
    const log = await listAudit(db);
    expect(log.filter((e) => e.entity === 'transaction').map((e) => e.action)).toEqual(['delete', 'update', 'create']);
  });

  test('failed operation rolls back atomically', async () => {
    const { cash } = await wallets();
    const before = (await listAudit(db)).length;
    await expect(
      db.transaction(async () => {
        await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 500, date: '2026-12-01' });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await walletBalance(db, cash.id)).toBe(100_000_00);
    expect((await listAudit(db)).length).toBe(before);
  });

  test('wallet with history cannot be deleted', async () => {
    const { cash } = await wallets();
    await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 500, date: '2026-12-01' });
    await expect(deleteWallet(db, cash.id)).rejects.toThrow('wallet_in_use');
  });

  test('reconcile creates an adjustment that is excluded from cash flow', async () => {
    const { cash } = await wallets();
    const delta = await reconcileWallet(db, cash.id, 99_000_00, '2026-12-03');
    expect(delta).toBe(-1_000_00);
    expect(await walletBalance(db, cash.id)).toBe(99_000_00);
    expect((await cashFlow(db, '2026-12-01', '2026-12-31')).expense).toEqual({});
  });

  test('search and filtering', async () => {
    const { cash, usd } = await wallets();
    await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 500, date: '2026-12-01', note: 'bread' });
    await createTransaction(db, { type: 'expense', walletId: usd.id, amount: 500, date: '2026-11-01', note: 'book' });
    expect((await listTransactions(db, { search: 'bread' })).length).toBe(1);
    expect((await listTransactions(db, { from: '2026-12-01' })).length).toBe(1);
    expect((await listTransactions(db, { walletId: usd.id }))[0].note).toBe('book');
  });
});

describe('multi-currency', () => {
  test('never combines currencies without an explicit rate', async () => {
    const { cash, usd } = await wallets();
    await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 13_000_00, date: '2026-12-01' });
    await createTransaction(db, { type: 'expense', walletId: usd.id, amount: 10_00, date: '2026-12-01' });
    let cf = await cashFlowIn(db, '2026-12-01', '2026-12-31', 'SYP');
    expect(cf.expense.total).toBe(13_000_00);
    expect(cf.expense.missing).toEqual({ USD: 10_00 });
    expect(cf.complete).toBe(false);

    await setRate(db, 'USD', 'SYP', '13000', '2026-11-30');
    cf = await cashFlowIn(db, '2026-12-01', '2026-12-31', 'SYP');
    expect(cf.expense.total).toBe(13_000_00 + 130_000_00);
    expect(cf.complete).toBe(true);
  });

  test('uses inverse rate and the latest rate on or before the date', async () => {
    await setRate(db, 'USD', 'SYP', '12000', '2026-10-01');
    await setRate(db, 'USD', 'SYP', '13000', '2026-12-01');
    expect(await getRate(db, 'USD', 'SYP', '2026-11-15')).toBe('12000');
    expect(await getRate(db, 'USD', 'SYP', '2026-12-10')).toBe('13000');
    expect(Number(await getRate(db, 'SYP', 'USD', '2026-12-10'))).toBeCloseTo(1 / 13000, 12);
    expect(await getRate(db, 'EUR', 'SYP', '2026-12-10')).toBeNull();
    expect(await getRate(db, 'USD', 'SYP', '2026-09-01')).toBeNull();
  });

  test('net worth reports missing rates instead of guessing', async () => {
    await wallets();
    const nw = await netWorth(db, 'SYP', '2026-12-10');
    expect(nw.assets).toBe(100_000_00);
    expect(nw.missingRates).toEqual(['USD']);
    expect(nw.byCurrency.assets).toEqual({ SYP: 100_000_00, USD: 500_00 });
    await setRate(db, 'USD', 'SYP', '13000', '2026-12-01');
    const nw2 = await netWorth(db, 'SYP', '2026-12-10');
    expect(nw2.assets).toBe(100_000_00 + 6_500_000_00);
    expect(nw2.missingRates).toEqual([]);
  });
});

describe('debts', () => {
  test('borrowing and repaying are not income/expense; balances and net worth are right', async () => {
    const { cash } = await wallets();
    const d = await createDebt(db, { direction: 'i_owe', counterparty: 'Omar', currency: 'SYP', startDate: '2026-12-01' }, { walletId: cash.id, amount: 50_000_00 });
    expect(await walletBalance(db, cash.id)).toBe(150_000_00);
    expect(await debtOutstanding(db, d)).toBe(50_000_00);
    await repay(db, d.id, cash.id, 20_000_00, '2026-12-05');
    expect(await debtOutstanding(db, d)).toBe(30_000_00);
    await expect(repay(db, d.id, cash.id, 40_000_00, '2026-12-06')).rejects.toThrow('repayment_exceeds_outstanding');
    const cf = await cashFlow(db, '2026-12-01', '2026-12-31');
    expect(cf.income).toEqual({});
    expect(cf.expense).toEqual({});
    const nw = await netWorth(db, 'SYP', '2026-12-31');
    expect(nw.liabilities).toBe(30_000_00);
    await repay(db, d.id, cash.id, 30_000_00, '2026-12-07');
    expect((await getDebt(db, d.id))!.closed).toBe(1);
  });

  test('money lent to others is a receivable', async () => {
    const { cash } = await wallets();
    const d = await createDebt(db, { direction: 'owed_to_me', counterparty: 'Sami', currency: 'SYP', startDate: '2026-12-01', openingAmount: 5_000_00 });
    await increaseDebt(db, d.id, cash.id, 10_000_00, '2026-12-02');
    expect(await walletBalance(db, cash.id)).toBe(90_000_00);
    expect(await debtOutstanding(db, d)).toBe(15_000_00);
    const nw = await netWorth(db, 'SYP', '2026-12-31');
    expect(nw.receivables).toBe(15_000_00);
    expect(nw.netWorth).toBe(90_000_00 + 15_000_00);
  });

  test('debt payment from a wallet in another currency is rejected', async () => {
    const { usd } = await wallets();
    const d = await createDebt(db, { direction: 'i_owe', counterparty: 'X', currency: 'SYP', startDate: '2026-12-01', openingAmount: 100 });
    await expect(repay(db, d.id, usd.id, 50, '2026-12-02')).rejects.toThrow('debt_currency_mismatch');
  });
});

describe('savings goals', () => {
  test('contributions are tagged transfers; progress tracks them', async () => {
    const { cash } = await wallets();
    const sv = await createWallet(db, { name: 'Savings', kind: 'savings', currency: 'SYP' });
    const g = await createGoal(db, { name: 'Laptop', walletId: sv.id, targetAmount: 40_000_00, targetDate: '2027-04-10' });
    await contribute(db, g.id, cash.id, 10_000_00, '2026-12-10');
    const p = await goalProgress(db, g, '2026-12-10');
    expect(p.saved).toBe(10_000_00);
    expect(p.ratio).toBeCloseTo(0.25);
    expect(p.monthlyNeeded).toBe(Math.ceil(30_000_00 / 4));
    expect((await cashFlow(db, '2026-12-01', '2026-12-31')).expense).toEqual({});
  });
});

describe('budgets', () => {
  test('tracks spending per period including subcategories and rollover', async () => {
    const { cash } = await wallets();
    const food = (await listCategories(db, 'expense')).find((c) => c.name.startsWith('Food'))!;
    const b = await createBudget(db, { name: 'Food', categoryId: food.id, currency: 'SYP', amount: 30_000_00, period: 'monthly' });
    await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 12_000_00, categoryId: food.id, date: '2026-12-03' });
    await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 9_000_00, categoryId: food.id, date: '2026-11-30' });
    const s = await budgetStatus(db, b, '2026-12-10');
    expect(s.spent).toBe(12_000_00);
    expect(s.remaining).toBe(18_000_00);
    expect(s.from).toBe('2026-12-01');
    expect(s.to).toBe('2026-12-31');
  });

  test('budget only accepts expense categories', async () => {
    await expect(createBudget(db, { name: 'x', categoryId: (await cat('income')).id, currency: 'SYP', amount: 1, period: 'monthly' })).rejects.toThrow('budget_needs_expense_category');
  });
});

describe('recurring transactions', () => {
  test('posts due occurrences idempotently and clamps month ends', async () => {
    const { cash } = await wallets();
    const r = await createRule(db, { type: 'expense', walletId: cash.id, amount: 1_000_00, frequency: 'monthly', startDate: '2026-01-31', autoPost: true });
    const first = await processDueRules(db, '2026-04-15');
    expect(first.posted).toBe(3);
    const dates = (await listTransactions(db, {})).map((t) => t.date).sort();
    expect(dates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
    const again = await processDueRules(db, '2026-04-15');
    expect(again.posted).toBe(0);
    const row = await db.first<{ next_date: string }>('SELECT next_date FROM recurring_rules WHERE id=?', [r.id]);
    expect(row!.next_date).toBe('2026-04-30');
  });

  test('stops at end date', async () => {
    const { cash } = await wallets();
    await createRule(db, { type: 'income', walletId: cash.id, amount: 100, frequency: 'weekly', startDate: '2026-12-01', endDate: '2026-12-15', autoPost: true });
    const r = await processDueRules(db, '2027-01-31');
    expect(r.posted).toBe(3);
  });

  test('database prevents duplicate posting for the same occurrence', async () => {
    const { cash } = await wallets();
    const r = await createRule(db, { type: 'expense', walletId: cash.id, amount: 100, frequency: 'daily', startDate: '2026-12-01' });
    await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 100, date: '2026-12-01' }, { recurringRuleId: r.id, occurrenceDate: '2026-12-01' });
    await expect(
      createTransaction(db, { type: 'expense', walletId: cash.id, amount: 100, date: '2026-12-01' }, { recurringRuleId: r.id, occurrenceDate: '2026-12-01' }),
    ).rejects.toThrow();
  });
});

describe('reports', () => {
  test('category breakdown, daily limit, safe daily spend and forecast', async () => {
    const { cash } = await wallets();
    const food = (await listCategories(db, 'expense')).find((c) => c.name.startsWith('Food'))!;
    await createTransaction(db, { type: 'income', walletId: cash.id, amount: 300_000_00, categoryId: (await cat('income')).id, date: '2026-12-01' });
    await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 6_000_00, categoryId: food.id, date: '2026-12-10' });
    const bc = await byCategoryIn(db, 'expense', '2026-12-01', '2026-12-31', 'SYP');
    expect(bc[0].converted.total).toBe(6_000_00);
    const dl = await dailyLimitStatus(db, 10_000_00, 'SYP', '2026-12-10');
    expect(dl.remainingToday).toBe(4_000_00);
    const sd = await safeDailySpend(db, '2026-12-10', 'SYP');
    expect(sd.daysLeft).toBe(22);
    // Based on real available money (opening 100k + 300k income − 6k spent), not income − expenses.
    expect(sd.perDay).toBe(Math.floor((100_000_00 + 300_000_00 - 6_000_00) / 22));
    const fc = await forecast(db, '2026-12-10', 'SYP', 30);
    expect(fc.points).toHaveLength(30);
    expect(fc.points[29].balance).toBeGreaterThan(fc.points[0].balance);
  });
});

describe('integrity', () => {
  test('clean database passes; injected corruption is detected', async () => {
    const { cash, usd } = await wallets();
    await createTransaction(db, { type: 'expense', walletId: cash.id, amount: 100, date: '2026-12-01' });
    expect((await checkIntegrity(db)).ok).toBe(true);
    await db.run("UPDATE transactions SET wallet_id=? WHERE type='expense'", [usd.id]);
    const r = await checkIntegrity(db);
    expect(r.ok).toBe(false);
    expect(r.issues.map((i) => i.code)).toContain('tx_currency_mismatch');
  });

  test('FinanceError carries a stable code', async () => {
    try {
      await createTransaction(db, { type: 'expense', walletId: 'nope', amount: 1, date: '2026-12-01' });
    } catch (e) {
      expect(e).toBeInstanceOf(FinanceError);
      expect((e as FinanceError).code).toBe('wallet_not_found');
    }
  });
});
