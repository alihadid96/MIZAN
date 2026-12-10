import type { Db } from './types';

/**
 * Ordered, append-only migrations. Never edit a shipped migration; add a new one.
 * Each migration runs inside a transaction together with the user_version bump,
 * so an upgrade either fully applies or leaves the database untouched.
 */
export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE wallets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cash','bank','card','savings','ewallet','other')),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  opening_balance INTEGER NOT NULL DEFAULT 0,
  color TEXT,
  icon TEXT,
  include_in_net_worth INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_ar TEXT,
  type TEXT NOT NULL CHECK (type IN ('income','expense')),
  parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  color TEXT,
  icon TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE debts (
  id TEXT PRIMARY KEY,
  direction TEXT NOT NULL CHECK (direction IN ('i_owe','owed_to_me')),
  counterparty TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  opening_amount INTEGER NOT NULL DEFAULT 0 CHECK (opening_amount >= 0),
  start_date TEXT NOT NULL,
  due_date TEXT,
  note TEXT,
  closed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE savings_goals (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  target_amount INTEGER NOT NULL CHECK (target_amount > 0),
  target_date TEXT,
  note TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE recurring_rules (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('income','expense','transfer')),
  wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  to_wallet_id TEXT REFERENCES wallets(id) ON DELETE RESTRICT,
  amount INTEGER NOT NULL CHECK (amount > 0),
  to_amount INTEGER CHECK (to_amount IS NULL OR to_amount > 0),
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  note TEXT,
  frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly','monthly','yearly')),
  interval INTEGER NOT NULL DEFAULT 1 CHECK (interval >= 1),
  anchor_day INTEGER,
  start_date TEXT NOT NULL,
  end_date TEXT,
  next_date TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('income','expense','transfer','debt_in','debt_out','adjustment')),
  wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  amount INTEGER NOT NULL CHECK (amount <> 0),
  currency TEXT NOT NULL,
  to_wallet_id TEXT REFERENCES wallets(id) ON DELETE RESTRICT,
  to_amount INTEGER,
  to_currency TEXT,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  debt_id TEXT REFERENCES debts(id) ON DELETE RESTRICT,
  goal_id TEXT REFERENCES savings_goals(id) ON DELETE SET NULL,
  recurring_rule_id TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL,
  occurrence_date TEXT,
  date TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (type = 'adjustment' OR amount > 0),
  CHECK ((type = 'transfer') = (to_wallet_id IS NOT NULL)),
  CHECK (type <> 'transfer' OR (to_amount > 0 AND to_currency IS NOT NULL AND to_wallet_id <> wallet_id)),
  CHECK ((type IN ('debt_in','debt_out')) = (debt_id IS NOT NULL))
);
CREATE INDEX ix_tx_date ON transactions(date);
CREATE INDEX ix_tx_wallet ON transactions(wallet_id, date);
CREATE INDEX ix_tx_to_wallet ON transactions(to_wallet_id, date);
CREATE INDEX ix_tx_category ON transactions(category_id, date);
CREATE INDEX ix_tx_debt ON transactions(debt_id);
CREATE INDEX ix_tx_goal ON transactions(goal_id);
CREATE UNIQUE INDEX ux_tx_recurring ON transactions(recurring_rule_id, occurrence_date)
  WHERE recurring_rule_id IS NOT NULL;

CREATE TABLE budgets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE CASCADE,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  amount INTEGER NOT NULL CHECK (amount > 0),
  period TEXT NOT NULL CHECK (period IN ('weekly','monthly','yearly')),
  rollover INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE exchange_rates (
  id TEXT PRIMARY KEY,
  base TEXT NOT NULL CHECK (length(base) = 3),
  quote TEXT NOT NULL CHECK (length(quote) = 3),
  rate TEXT NOT NULL,
  date TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','online')),
  created_at TEXT NOT NULL,
  CHECK (base <> quote)
);
CREATE UNIQUE INDEX ux_rate ON exchange_rates(base, quote, date);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  before_json TEXT,
  after_json TEXT
);
CREATE INDEX ix_audit_at ON audit_log(at);
`,
  },
  {
    // v2: multi-source income, allocation engine, savings accounts, donations,
    // commitments, monthly planning, refunds and historical FX snapshots.
    version: 2,
    sql: `
ALTER TABLE categories ADD COLUMN essential INTEGER NOT NULL DEFAULT 0;
ALTER TABLE categories ADD COLUMN is_donation INTEGER NOT NULL DEFAULT 0;

ALTER TABLE wallets ADD COLUMN target_amount INTEGER CHECK (target_amount IS NULL OR target_amount > 0);
ALTER TABLE wallets ADD COLUMN target_date TEXT;
ALTER TABLE wallets ADD COLUMN priority INTEGER NOT NULL DEFAULT 0;
ALTER TABLE wallets ADD COLUMN description TEXT;
ALTER TABLE wallets ADD COLUMN savings_type TEXT;

CREATE TABLE income_sources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('employment','second_employment','freelance','project','consulting','business','investment','bonus','gift','other')),
  payer TEXT,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  expected_amount INTEGER CHECK (expected_amount IS NULL OR expected_amount > 0),
  frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('weekly','biweekly','monthly','quarterly','yearly','irregular','once')),
  payment_day INTEGER CHECK (payment_day IS NULL OR payment_day BETWEEN 1 AND 31),
  wallet_id TEXT REFERENCES wallets(id) ON DELETE SET NULL,
  start_date TEXT NOT NULL,
  end_date TEXT,
  description TEXT,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE salary_history (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES income_sources(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  effective_from TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_salary ON salary_history(source_id, effective_from);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES income_sources(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  client TEXT,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  agreed_amount INTEGER NOT NULL CHECK (agreed_amount > 0),
  start_date TEXT NOT NULL,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','on_hold','completed','cancelled')),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Planned payment milestones of a project (actual receipts are income transactions).
CREATE TABLE project_payments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  due_date TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE allocation_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_ar TEXT,
  -- savings: money is moved into a savings wallet; reserve: money is earmarked inside spending wallets
  kind TEXT NOT NULL CHECK (kind IN ('savings','reserve')),
  wallet_id TEXT REFERENCES wallets(id) ON DELETE SET NULL,
  expense_category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  color TEXT,
  icon TEXT,
  is_system INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE allocation_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_id TEXT REFERENCES income_sources(id) ON DELETE CASCADE,
  source_kind TEXT CHECK (source_kind IS NULL OR source_kind IN ('salary','freelance','any')),
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE allocation_template_items (
  id TEXT PRIMARY KEY,
  template_id TEXT NOT NULL REFERENCES allocation_templates(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES allocation_categories(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('percent','fixed')),
  -- percent: basis points (2000 = 20%); fixed: minor units in the currency column
  value INTEGER NOT NULL CHECK (value > 0),
  currency TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  CHECK (mode <> 'percent' OR value <= 10000),
  CHECK (mode <> 'fixed' OR currency IS NOT NULL)
);

CREATE TABLE financial_commitments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  allocation_category_id TEXT REFERENCES allocation_categories(id) ON DELETE SET NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','cancelled')),
  payee TEXT,
  recurring_rule_id TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL,
  occurrence_date TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_commit_rule ON financial_commitments(recurring_rule_id, occurrence_date) WHERE recurring_rule_id IS NOT NULL;
CREATE INDEX ix_commit_due ON financial_commitments(status, due_date);

ALTER TABLE recurring_rules ADD COLUMN auto_post INTEGER NOT NULL DEFAULT 0;
ALTER TABLE recurring_rules ADD COLUMN income_source_id TEXT REFERENCES income_sources(id) ON DELETE SET NULL;
-- Accounting fix: expected income and unpaid bills are not actual transactions.
-- Income/expense rules now create expected items / commitments; transfers keep auto-posting.
UPDATE recurring_rules SET auto_post = CASE WHEN type = 'transfer' THEN 1 ELSE 0 END;

-- Rebuild transactions to add the 'refund' type and the new link columns (SQLite cannot alter CHECKs).
CREATE TABLE transactions_v2 (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('income','expense','refund','transfer','debt_in','debt_out','adjustment')),
  wallet_id TEXT NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
  amount INTEGER NOT NULL CHECK (amount <> 0),
  currency TEXT NOT NULL,
  to_wallet_id TEXT REFERENCES wallets(id) ON DELETE RESTRICT,
  to_amount INTEGER,
  to_currency TEXT,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  debt_id TEXT REFERENCES debts(id) ON DELETE RESTRICT,
  goal_id TEXT REFERENCES savings_goals(id) ON DELETE SET NULL,
  recurring_rule_id TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL,
  occurrence_date TEXT,
  date TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  income_source_id TEXT REFERENCES income_sources(id) ON DELETE SET NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  milestone_id TEXT REFERENCES project_payments(id) ON DELETE SET NULL,
  commitment_id TEXT REFERENCES financial_commitments(id) ON DELETE SET NULL,
  reserve_category_id TEXT REFERENCES allocation_categories(id) ON DELETE SET NULL,
  refund_of TEXT,
  payee TEXT,
  donation_type TEXT CHECK (donation_type IS NULL OR donation_type IN ('charity','family','emergency','religious','general','other')),
  essential INTEGER CHECK (essential IS NULL OR essential IN (0,1)),
  payment_method TEXT,
  rate_to_base TEXT,
  base_currency TEXT,
  CHECK (type = 'adjustment' OR amount > 0),
  CHECK ((type = 'transfer') = (to_wallet_id IS NOT NULL)),
  CHECK (type <> 'transfer' OR (to_amount > 0 AND to_currency IS NOT NULL AND to_wallet_id <> wallet_id)),
  CHECK ((type IN ('debt_in','debt_out')) = (debt_id IS NOT NULL)),
  CHECK (donation_type IS NULL OR type = 'expense'),
  CHECK (income_source_id IS NULL OR type IN ('income','expense','refund')),
  CHECK (project_id IS NULL OR type = 'income')
);
INSERT INTO transactions_v2 (id,type,wallet_id,amount,currency,to_wallet_id,to_amount,to_currency,category_id,debt_id,goal_id,
  recurring_rule_id,occurrence_date,date,note,created_at,updated_at)
  SELECT id,type,wallet_id,amount,currency,to_wallet_id,to_amount,to_currency,category_id,debt_id,goal_id,
  recurring_rule_id,occurrence_date,date,note,created_at,updated_at FROM transactions;
DROP TABLE transactions;
ALTER TABLE transactions_v2 RENAME TO transactions;
CREATE INDEX ix_tx_date ON transactions(date);
CREATE INDEX ix_tx_wallet ON transactions(wallet_id, date);
CREATE INDEX ix_tx_to_wallet ON transactions(to_wallet_id, date);
CREATE INDEX ix_tx_category ON transactions(category_id, date);
CREATE INDEX ix_tx_debt ON transactions(debt_id);
CREATE INDEX ix_tx_goal ON transactions(goal_id);
CREATE INDEX ix_tx_source ON transactions(income_source_id, date);
CREATE INDEX ix_tx_project ON transactions(project_id);
CREATE INDEX ix_tx_commitment ON transactions(commitment_id);
CREATE INDEX ix_tx_reserve ON transactions(reserve_category_id);
CREATE UNIQUE INDEX ux_tx_recurring ON transactions(recurring_rule_id, occurrence_date)
  WHERE recurring_rule_id IS NOT NULL;

-- Money set aside after it is received. Never an expense by itself.
--  transfer: moved to a savings wallet (transfer_tx_id); reserve: earmarked; release: un-earmarked.
CREATE TABLE allocations (
  id TEXT PRIMARY KEY,
  income_tx_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
  category_id TEXT NOT NULL REFERENCES allocation_categories(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('transfer','reserve','release')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  date TEXT NOT NULL,
  transfer_tx_id TEXT REFERENCES transactions(id) ON DELETE CASCADE,
  note TEXT,
  created_at TEXT NOT NULL,
  CHECK ((kind = 'transfer') = (transfer_tx_id IS NOT NULL))
);
CREATE INDEX ix_alloc_income ON allocations(income_tx_id);
CREATE INDEX ix_alloc_cat ON allocations(category_id, currency);

CREATE TABLE financial_periods (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (length(currency) = 3),
  income_target INTEGER,
  expense_target INTEGER,
  savings_target INTEGER,
  donation_target INTEGER,
  notes TEXT,
  closed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX ux_period ON financial_periods(month, currency);

-- Read-only views exposing the unified ledger under domain names (no duplicated data).
CREATE VIEW income_transactions AS SELECT * FROM transactions WHERE type = 'income';
CREATE VIEW donations AS
  SELECT t.* FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
   WHERE t.type = 'expense' AND (t.donation_type IS NOT NULL OR c.is_donation = 1);
CREATE VIEW savings_accounts AS SELECT * FROM wallets WHERE kind = 'savings';
CREATE VIEW savings_transactions AS
  SELECT t.* FROM transactions t
   WHERE t.wallet_id IN (SELECT id FROM wallets WHERE kind='savings')
      OR t.to_wallet_id IN (SELECT id FROM wallets WHERE kind='savings');
`,
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/** Tables included in backups, in dependency-safe insertion order. */
export const BACKUP_TABLES = [
  'settings',
  'wallets',
  'categories',
  'debts',
  'savings_goals',
  'income_sources',
  'salary_history',
  'projects',
  'project_payments',
  'allocation_categories',
  'allocation_templates',
  'allocation_template_items',
  'recurring_rules',
  'financial_commitments',
  'transactions',
  'allocations',
  'budgets',
  'exchange_rates',
  'financial_periods',
  'audit_log',
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

export async function getSchemaVersion(db: Db): Promise<number> {
  const row = await db.first<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

export interface MigrateOptions {
  /** Called once before an existing database (from > 0) is upgraded — used to take a safety backup. */
  beforeUpgrade?: (from: number, to: number) => Promise<void>;
}

export async function migrate(db: Db, opts: MigrateOptions = {}): Promise<{ from: number; to: number }> {
  await db.exec('PRAGMA foreign_keys = ON');
  const from = await getSchemaVersion(db);
  if (from > LATEST_SCHEMA_VERSION) {
    // Database written by a newer app version: refuse rather than corrupt it.
    throw new Error('database_newer_than_app');
  }
  if (from > 0 && from < LATEST_SCHEMA_VERSION && opts.beforeUpgrade) {
    // Abort the upgrade if the safety backup fails.
    await opts.beforeUpgrade(from, LATEST_SCHEMA_VERSION);
  }
  for (const m of MIGRATIONS) {
    if (m.version <= from) continue;
    await db.transaction(async () => {
      await db.exec(m.sql);
      await db.exec(`PRAGMA user_version = ${m.version}`);
    });
  }
  return { from, to: LATEST_SCHEMA_VERSION };
}
