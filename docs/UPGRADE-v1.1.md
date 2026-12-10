# MIZAN 1.1 — Personal financial management & accounting upgrade

This upgrades the existing app in place. No data is reset: the database is migrated from schema v1 to v2 on the
first unlock, and an encrypted snapshot of the v1 data is saved first (the upgrade is aborted if the snapshot fails).

## 1. Audit of v1 calculations (fixed)

| Issue in v1 | Why it was wrong | Fix in v1.1 |
|---|---|---|
| Recurring income rules posted salary automatically | Counted *expected* income as received cash | Income rules now wait on the dashboard ("Waiting for confirmation") until you confirm the real amount |
| Recurring expense rules posted bills automatically | Counted *unpaid* bills as expenses | Expense rules now create **commitments**; they become expenses only when paid (partial payments allowed) |
| Reports converted currencies at the period-end rate | A Nov payment at 11,000 SYP/USD was converted at Dec's 13,000 | Each transaction is converted at the rate valid on **its own date**; the rate is also snapshotted on the transaction (`rate_to_base`) |
| "Safe to spend" = month income − expenses | Ignored opening balances, savings moves, reserves | Now = available balance − unpaid bills not covered by reserves − remaining recurring bills, ÷ days left |
| No refunds | A returned purchase could only be entered as income | New `refund` type: reduces expenses, never income |

Existing rules: income/expense rules are switched to "expected" mode (`auto_post = 0`); transfer rules keep posting
automatically. You can turn **Post automatically** back on per rule (e.g. an automatic bank debit).

## 2. New database objects (migration v2)

New tables: `income_sources`, `salary_history`, `projects`, `project_payments` (milestones), `allocation_categories`,
`allocations`, `allocation_templates`, `allocation_template_items`, `financial_commitments`, `financial_periods`.

Extended: `transactions` (rebuilt to add `refund` and the columns `income_source_id`, `project_id`, `milestone_id`,
`commitment_id`, `reserve_category_id`, `refund_of`, `payee`, `donation_type`, `essential`, `payment_method`,
`rate_to_base`, `base_currency`), `wallets` (savings `target_amount`, `target_date`, `priority`, `description`,
`savings_type`), `categories` (`essential`, `is_donation`), `recurring_rules` (`auto_post`, `income_source_id`).

Reused instead of duplicated (one ledger = no double counting), exposed as read-only **views**:
`income_transactions`, `donations`, `savings_accounts` (wallets of type Savings), `savings_transactions`.

## 3. Accounting model

All figures come from wallet balances and the single transaction ledger.

| Figure | Definition |
|---|---|
| Total income | Σ actual income transactions (expected income never counts) |
| Total expenses | Σ expenses − Σ refunds (transfers, savings moves, allocations, debts, adjustments excluded) |
| Total donations | Σ donation expenses — a subset of expenses, never subtracted twice |
| Total savings | Σ balances of Savings wallets |
| Reserved | Σ (reserve allocations − releases − expenses paid from that reserve), per purpose & currency, never negative |
| Available | Σ spending-wallet balances − Reserved |
| Net cash flow | Income − Expenses |
| Total assets | Cash & bank + Savings (receivables shown separately) |
| Net worth | Assets + receivables − liabilities |

Allocation is never an expense: a **savings** allocation is a real transfer into a Savings wallet; a **reserve**
allocation only earmarks money (rent, bills, donations…). An allocation linked to an income can never exceed that
income's unallocated part, and no allocation can exceed available money. Currencies are never added without an
explicit rate; amounts lacking a rate are listed as "not converted".

## 4. Calculation examples (these are automated tests)

**Scenario 1** — opening $0; Job A $1,200 + Job B $500 + freelance $800; $500 to savings; donation $100; rent $400; other $300
→ income $2,500 · expenses $800 (donation included once) · donations $100 · savings $500 · **available $1,200** · **assets $1,700** · net worth $1,700.

**Scenario 2** — receive $1,000; $200 → savings; reserve $300 rent; donate $100; groceries $200
→ savings $200 · reserved $300 · donations $100 · other expenses $200 · **available $200** · this income: $500 allocated, $500 unallocated.
Paying the $300 rent "from reserve" then leaves reserved $0 and available still $200.

**Scenario 3** — project agreed $1,000, receive $500
→ received $500 · outstanding $500 · available rises by exactly $500; the remaining milestone appears only as *expected* income in the monthly plan.

**Templates** — 20% savings / 10% donations / 30% bills / 10% emergency on $1,500 → 300 / 150 / 450 / 150, $450 stays available.

**History** — 11,000,000 SYP received in Nov at 11,000 and 13,000,000 SYP in Dec at 13,000 = **$2,000** (not $1,846 at a single rate).

## 5. New screens

Income sources (list, detail with salary history, projects & milestones, record payment) · Distribute money (with
templates, live validation) · Allocation hub (available vs reserved, release, undo, purposes) · Templates · Savings
accounts (deposit / withdraw / move between, growth chart, goals) · Donations (month/year totals, by recipient, by type,
chart) · Bills & commitments (partial pay, cancel) · Monthly plan (expected vs actual with differences, targets) ·
Upgraded dashboard (9 cards, insights, income by source, 4 charts, month/year/custom range).

## 6. Files

New engine: `src/core/engine/{allocations,position,incomeSources,commitments,donations,planning,insights}.ts`.
Changed engine: `transactions, wallets, categories, recurring, reports, fx, integrity, settings, index`, `db/schema.ts`,
`backup/backup.ts`. Platform: `database.ts` (pre-migration backup, on-device backup key), `backupService.ts` (safety backups).
UI: 17 new routes in `src/app/`, updated dashboard, transaction / wallet / category / rule forms, settings, backup, More tab,
`ui/PeriodPicker.tsx`, `ui/charts.tsx`. i18n: ~190 new Arabic/English strings. Tests: `tests/v2-accounting.test.ts`.

## 7. Known limitations

- Reserves are tracked per purpose and **currency**, not per wallet: "available" in a currency is the total of all spending wallets in it.
- Fixed-amount template items in another currency than the payment are skipped (no implicit conversion).
- Expected income from "irregular" sources is not projected (only milestones and regular schedules are).
- The forecast chart includes expected recurring income by design (it is a projection); balances and "available" never do.
- Dates are entered as YYYY-MM-DD text (no date picker yet).
