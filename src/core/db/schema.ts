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
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/** Tables included in backups, in dependency-safe insertion order. */
export const BACKUP_TABLES = [
  'settings',
  'wallets',
  'categories',
  'debts',
  'savings_goals',
  'recurring_rules',
  'transactions',
  'budgets',
  'exchange_rates',
  'audit_log',
] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

export async function getSchemaVersion(db: Db): Promise<number> {
  const row = await db.first<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

export async function migrate(db: Db): Promise<{ from: number; to: number }> {
  await db.exec('PRAGMA foreign_keys = ON');
  const from = await getSchemaVersion(db);
  if (from > LATEST_SCHEMA_VERSION) {
    // Database written by a newer app version: refuse rather than corrupt it.
    throw new Error('database_newer_than_app');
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
