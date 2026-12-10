# Architecture

## Principles

1. **Single user, single device.** No accounts, registration, sync, multi-user or family features.
2. **Offline-first by construction.** There is no server. Every calculation, report and export runs on the device.
3. **Engine independent from UI.** `src/core` has no React / React Native imports and talks to storage through a tiny `Db` interface. The same code runs on the phone (expo-sqlite + SQLCipher) and in Node tests (node:sqlite).
4. **Correctness over convenience.** Integer minor units, explicit rates, atomic writes, ledger-derived balances.

## Layers

```
 ┌──────────────── UI (Expo Router screens, src/app, src/screens, src/ui) ────────────────┐
 │  TanStack Query (cache, invalidated after every write)  ·  Zustand (session, settings) │
 ├────────────────────────── Platform (src/platform) ─────────────────────────────────────┤
 │ database.ts  SQLCipher open/close   auth.ts  PIN/password/biometric/recovery           │
 │ keystore.ts  SecureStore (Keystore/Keychain)   backupService / exportService / files    │
 │ onlineRates.ts  ← the ONLY network code (opt-in, off by default)                        │
 ├────────────────────────── Core (src/core, pure TS) ────────────────────────────────────┤
 │ money · db/schema (migrations) · engine/* · security/crypto · backup · export          │
 └────────────────────────────────────────────────────────────────────────────────────────┘
```

## Data model

Schema v2 (v1.1) adds income sources, allocations, commitments and planning — see [UPGRADE-v1.1.md](UPGRADE-v1.1.md) for the full list and the accounting model.

### Core tables (since v1)

| Table | Purpose |
|---|---|
| `wallets` | name, kind, **immutable currency**, opening balance, archive flag |
| `categories` | bilingual names, type income/expense, optional parent |
| `transactions` | `income`, `expense`, `transfer`, `debt_in`, `debt_out`, `adjustment`; amount (minor units, > 0 except adjustments); transfer target wallet + received amount/currency; links to debt, goal, recurring rule |
| `budgets` | category (or all), currency, amount, period, rollover |
| `savings_goals` | target, date, linked savings wallet |
| `debts` | direction, counterparty, currency, opening amount, due date |
| `recurring_rules` | template + schedule (`frequency`, `interval`, `anchor_day`, `next_date`, `end_date`) |
| `exchange_rates` | `1 base = rate quote` on a date (manual or online) |
| `settings` | JSON values validated by Zod |
| `audit_log` | every create/update/delete/restore with before/after JSON |

CHECK constraints enforce: positive amounts, transfers have a different target wallet and a received amount,
debt movements reference a debt. A unique index on `(recurring_rule_id, occurrence_date)` makes recurring posting idempotent.

### Balances

`balance = opening + income + debt_in + adjustments − expense − debt_out − transfers out + transfers in (received amount)`,
computed by SQL from the ledger every time.

### Multi-currency

- A transaction always takes its wallet's currency.
- A cross-currency transfer stores both sides; the rate is implied and shown, never assumed.
- Reports return per-currency totals. Conversion uses `getRate(from, to, date)` = the latest direct rate (or its inverse) on/before the date. No rate → the amount is listed under `missing` and **excluded** from converted totals, and the UI shows a warning.

### Migrations

`MIGRATIONS` is append-only. `migrate()` runs each pending migration and the `PRAGMA user_version` bump inside one
transaction, refuses to open a database written by a newer app version, and runs on every unlock — so app upgrades are safe.

### Integrity

`checkIntegrity()` runs `PRAGMA integrity_check`, `PRAGMA foreign_key_check` and financial invariants (currency
mismatches, self-transfers, wrong category types, duplicate recurring posts…). It runs after every restore (restore is
rolled back if it fails) and on demand from Settings.

## App lifecycle

1. Boot: read UI prefs (language/theme/biometric flag) from SecureStore, apply RTL (reload if changed), decide **setup** or **locked**.
2. Locked: nothing financial is rendered; the DB is closed and the key is not in memory.
3. Unlock → DEK → `openEncryptedDatabase` → migrate → session `unlocked` → dashboard.
4. On unlock / foreground: post due recurring items, run scheduled backup if due.
5. Background: privacy cover; lock immediately or after the configured grace period (closes DB, clears query cache).

## Backup format

```
"MIZANBK1" | uint32 header length | header JSON | AES-256-GCM( gzip( payload JSON ) )
header  = { v, app, kdf: pbkdf2-sha256, iter, salt, nonce, createdAt, schemaVersion, compression }   (authenticated as AAD)
payload = { format, version, schemaVersion, createdAt, appVersion, checksum: sha256(data), counts, data: { table: rows[] } }
```

Restore: decrypt → Zod validation → checksum → counts → schema version check → user confirmation (type RESTORE) →
safety backup of current data → single transaction: delete all, insert all, integrity check, audit entry.
Device-specific settings (biometric flag, auto-backup state) are preserved.
