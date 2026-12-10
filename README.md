# ميزان · Mizan

A standalone, offline-first personal finance app for **one person**, running entirely on their phone.
No account, no login, no backend, no cloud, no analytics. All data lives in an encrypted SQLite (SQLCipher)
database on the device and leaves it only when the user exports a backup or a report.

Arabic (default, full RTL) and English · light/dark themes · Android & iOS (React Native + Expo).

## Features

> **v1.1** adds multiple income sources, money allocation, savings accounts, donations, commitments, monthly planning
> and insights on top of a corrected accounting model — see [docs/UPGRADE-v1.1.md](docs/UPGRADE-v1.1.md).

| Area | What it does |
|---|---|
| Income sources | Unlimited jobs / freelance / consulting / … sources, salary history, projects with milestones and outstanding amounts, expected vs received |
| Allocation | Distribute received money to savings (real transfer) or reserves (earmarked), templates (% or fixed), validation, release & undo |
| Donations | Recipient, type, payment method, monthly/yearly totals, by recipient, target — counted once inside expenses |
| Commitments | Bills that are not expenses until paid; partial payments; recurring bills become commitments |
| Monthly plan | Expected income/expenses/debts vs actual, savings & donation targets, differences |
| Insights | Generated only from your data (income, top source, savings rate, donations, expense change, unallocated, safe-to-save, upcoming bills) |
| Security | First-launch setup, PIN (6–12 digits) or password, fingerprint/face through the OS, recovery code, auto-lock, progressive lockout (never permanent), screenshot blocking, privacy cover in the app switcher |
| Wallets | Cash / bank / card / savings / e-wallet, one currency each, ledger-derived balances, balance correction (audited adjustment), archive |
| Transactions | Income, expense, transfers (same- or cross-currency with an explicit received amount), search & filters, edit/delete with audit log |
| Budgets | Weekly / monthly / yearly, per category (incl. sub-categories) or all expenses, optional rollover |
| Savings goals | Target + date, contributions/withdrawals as tagged transfers, required monthly amount |
| Debts | "I owe" / "owed to me", opening amounts, borrowing/lending with cash movement, repayments (overpayment rejected), auto-settle |
| Recurring | Daily/weekly/monthly/yearly with interval and end date, month-end clamping, idempotent catch-up posting |
| Multi-currency | SYP, USD, EUR by default (add any ISO code). Rates are entered by the user; optional online update is **off by default** |
| Reports | Net worth (assets, receivables, liabilities), cash flow, 6-month chart, by category, daily limit, safe-to-spend per day, 90-day forecast |
| Backup | AES-256-GCM encrypted `.mizan` files with a password, verify before restore, safety backup before restore, scheduled local backups, save to any folder (Android SAF) or share |
| Export | PDF report (rendered on-device), Excel `.xlsx`, CSV (UTF-8 BOM for Arabic) |

## Financial rules enforced by the engine

- Money is stored as **integer minor units**; conversions use `decimal.js` with banker's rounding.
- **Transfers, debt movements and balance corrections are never income or expense.**
- **Currencies are never combined without an explicit exchange rate.** Totals that lack a rate are reported separately ("not converted") instead of being guessed.
- Every write runs in a database transaction together with its audit-log entry.
- Balances are always derived from the ledger, so they cannot drift.

## Project layout

```
src/
  core/            Pure TypeScript – no React Native imports (fully unit-tested)
    money.ts       Decimal-safe amounts, parsing (Arabic digits), formatting, conversion
    db/            Db interface, schema & migrations
    engine/        Wallets, transactions, budgets, savings, debts, recurring, FX, reports, integrity
    security/      PBKDF2 + AES-GCM key wrapping, recovery codes, PIN policy, lockout
    backup/        Encrypted backup format, verify, atomic restore
    export/        CSV / XLSX / printable HTML
  platform/        Expo bindings: SQLCipher DB, SecureStore/Keystore, biometrics, files, backup & export services
  state/           Zustand session store + TanStack Query helpers
  i18n/            Arabic & English dictionaries, RTL handling
  ui/              Theme, components, charts
  screens/         Setup, lock, recovery screens
  app/             Expo Router routes
tests/             Jest tests (engine runs against real SQLite via node:sqlite)
docs/              ARCHITECTURE.md, SECURITY.md, BUILD.md, TESTING.md
```

## Quick start

```bash
npm ci
npm test            # 61 tests: money, engine, v2 accounting scenarios, migration, security, backup, exports, privacy
npx tsc --noEmit
```

SQLCipher and biometrics need a native build (not Expo Go). See **docs/BUILD.md** for APK/AAB instructions
(GitHub Actions builds them automatically on every push).

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Security model](docs/SECURITY.md)
- [Build & release](docs/BUILD.md)
- [Testing & offline verification](docs/TESTING.md)
- [v1.1 upgrade: accounting audit, migration, examples](docs/UPGRADE-v1.1.md)
