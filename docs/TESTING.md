# Testing

## Automated (runs in CI on every push)

```bash
npm test
```

61 tests in 4 suites. The financial engine runs against a **real SQLite** database (Node's built-in `node:sqlite`)
through the same `Db` interface the app uses with SQLCipher.

| Suite | Covers |
|---|---|
| `money.test.ts` | Float-free parsing (incl. Arabic-Indic digits), rejecting bad/over-precise input, banker's rounding, overflow |
| `engine.test.ts` | Migrations (idempotent, refuse newer DB), balances, transfers excluded from income/expense, cross-currency transfers need an explicit amount, no currency mixing without a rate, inverse/dated rates, net worth with missing rates, debts (borrow/lend/repay/overpay/auto-close), savings goals, budgets with sub-categories, recurring (month-end clamp, idempotency, end date, DB-level duplicate guard), reports & forecast, integrity detection, atomic rollback, audit log |
| `v2-accounting.test.ts` | The three upgrade scenarios exactly, allocation limits & atomicity, templates, release/undo, savings deposits/withdrawals/moves, refunds, partial bill payments, recurring bills → commitments, income confirmation, salary history, historical multi-currency conversion, donations, monthly plan, insights, v1→v2 migration (data preserved, backup first, abort on backup failure), v1 and v2 backup restore |
| `security-backup.test.ts` | Key wrap/unwrap with PIN, password and recovery code; wrong secret; PIN policy; lockout schedule; backup round-trip; wrong password; ciphertext and header tampering; scheduled-backup key; failed restore leaves data untouched; device settings preserved; CSV/XLSX/PDF-HTML output (RTL, BOM, formula injection); **privacy: no network code outside the opt-in rates module, no analytics/ads/cloud SDKs** |

## Manual device checklist (airplane mode)

Install the APK, then **turn on airplane mode before first launch** and keep it on:

1. First launch shows security setup (no login/registration). Create a PIN, save the recovery code, enable fingerprint.
2. Kill and reopen the app → lock screen → fingerprint prompt → dashboard.
3. Create SYP, USD and EUR wallets; add income, expenses, a SYP→USD transfer (enter the received amount).
4. Dashboard shows "not converted: USD" until you add a USD→SYP rate; then net worth includes it.
5. Create a budget, a savings goal (contribute), a debt (repay part), a monthly recurring rent with a past start date → reopen app → items posted once.
6. Reports: charts and forecast render.
7. Background the app → it locks (default "immediately"). App switcher shows the ⚖ cover, not your data.
8. Wrong PIN 5× → countdown appears; app is never permanently locked. "Forgot PIN?" → recovery code → set new PIN → new recovery code shown.
9. Backup → save to a folder → Settings → Erase all data → set up again → Restore that backup → all records back.
10. Export PDF, Excel and CSV; open them (Arabic shows right-to-left).
11. Settings → Check data integrity → "All checks passed".

### Verifying that nothing is transmitted

- With airplane mode on, every feature above works (online rates are the only thing that needs the network, and they are off by default).
- Optional: with airplane mode **off**, route the phone through a proxy (e.g. mitmproxy / PCAPdroid) and use the app. You should see **no requests** unless you enabled online rates and pressed "Update now" (one GET to `open.er-api.com/v6/latest/<CODE>`).
- `grep -rn "fetch(" src/` returns only `src/platform/onlineRates.ts` — enforced by the privacy test.
