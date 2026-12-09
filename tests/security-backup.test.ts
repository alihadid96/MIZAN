import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { decryptBackup, deriveBackupKey, encryptBackup, readHeader, restoreSnapshot, snapshot } from '../src/core/backup/backup';
import { createTransaction, createWallet, listTransactions, setRate, updateSettings, getSettings, walletBalance } from '../src/core/engine';
import { toCsv, toXlsx, toReportHtml, type ExportLabels } from '../src/core/export/exporters';
import {
  generateRecoveryCode, lockoutDelayMs, normalizeRecoveryCode, sqlcipherKeyPragma, unwrapKey, validatePassword, validatePin, wrapKey,
} from '../src/core/security/crypto';
import { randomBytes } from '../src/core/util';
import { makeDb } from './helpers';

jest.setTimeout(60_000);

describe('key wrapping', () => {
  test('PIN, password and recovery code unwrap the same DEK; wrong secret fails', async () => {
    const dek = randomBytes(32);
    const w = await wrapKey(dek, '482915', 'pin', 1000);
    expect(JSON.stringify(w)).not.toContain('482915');
    expect(await unwrapKey(w, '482915')).toEqual(dek);
    expect(await unwrapKey(w, '482916')).toBeNull();
    const code = generateRecoveryCode();
    const wr = await wrapKey(dek, code, 'recovery', 1000);
    expect(await unwrapKey(wr, normalizeRecoveryCode(code.toLowerCase().replace(/-/g, ' ')))).toEqual(dek);
  });

  test('recovery code format and SQLCipher raw key pragma', () => {
    expect(generateRecoveryCode()).toMatch(/^[0-9A-Z]{5}(-[0-9A-Z]{5}){4}$/);
    expect(sqlcipherKeyPragma(new Uint8Array(32))).toBe(`PRAGMA key = "x'${'00'.repeat(32)}'"`);
  });

  test('PIN/password policy and progressive (never permanent) lockout', () => {
    expect(validatePin('123456')).toBe('pin_too_simple');
    expect(validatePin('111111')).toBe('pin_too_simple');
    expect(validatePin('12345')).toBe('pin_format');
    expect(validatePin('482915')).toBeNull();
    expect(validatePassword('short1')).toBe('password_too_short');
    expect(validatePassword('longpassword')).toBe('password_needs_letters_digits');
    expect(validatePassword('mizan2026ok')).toBeNull();
    expect(lockoutDelayMs(4)).toBe(0);
    expect(lockoutDelayMs(5)).toBe(30_000);
    expect(lockoutDelayMs(100)).toBe(3_600_000);
  });
});

describe('backup & restore', () => {
  async function populated() {
    const db = await makeDb();
    const w = await createWallet(db, { name: 'محفظة', kind: 'cash', currency: 'SYP', openingBalance: 1000 });
    const u = await createWallet(db, { name: 'USD', kind: 'cash', currency: 'USD' });
    await createTransaction(db, { type: 'expense', walletId: w.id, amount: 250, date: '2026-12-01', note: 'خبز' });
    await createTransaction(db, { type: 'transfer', walletId: w.id, toWalletId: u.id, amount: 500, toAmount: 1, date: '2026-12-02' });
    await setRate(db, 'USD', 'SYP', '13000', '2026-12-01');
    await updateSettings(db, { baseCurrency: 'USD', biometricEnabled: true });
    return { db, w };
  }

  test('round-trips all data through an encrypted file', async () => {
    const { db, w } = await populated();
    const snap = await snapshot(db, '1.0.0');
    const file = await encryptBackup(snap, { password: 'backup-pass-1' });
    expect(Buffer.from(file).includes(Buffer.from('خبز'))).toBe(false);
    expect(readHeader(file).header.app).toBe('mizan');

    const restored = await decryptBackup(file, 'backup-pass-1');
    const target = await makeDb();
    await updateSettings(target, { biometricEnabled: false });
    await restoreSnapshot(target, restored);
    expect(await walletBalance(target, w.id)).toBe(250);
    expect((await listTransactions(target)).length).toBe(2);
    const s = await getSettings(target);
    expect(s.baseCurrency).toBe('USD');
    expect(s.biometricEnabled).toBe(false); // device setting preserved
  });

  test('wrong password and tampering are detected', async () => {
    const { db } = await populated();
    const file = await encryptBackup(await snapshot(db, '1.0.0'), { password: 'pw-123456' });
    await expect(decryptBackup(file, 'nope-123')).rejects.toThrow('wrong_password_or_tampered');
    const bad = file.slice();
    bad[bad.length - 20] ^= 0xff;
    await expect(decryptBackup(bad, 'pw-123456')).rejects.toThrow('wrong_password_or_tampered');
    const badHeader = file.slice();
    badHeader[30] ^= 0x01;
    await expect(decryptBackup(badHeader, 'pw-123456')).rejects.toThrow();
    await expect(decryptBackup(new TextEncoder().encode('hello'), 'x')).rejects.toThrow('not_a_backup');
  });

  test('pre-derived key (scheduled backups) is decryptable with the password', async () => {
    const { db } = await populated();
    const k = await deriveBackupKey('sched-pass-9');
    const file = await encryptBackup(await snapshot(db, '1.0.0'), k);
    await expect(decryptBackup(file, 'sched-pass-9')).resolves.toBeTruthy();
  });

  test('a failing restore leaves existing data untouched', async () => {
    const { db } = await populated();
    const snap = await snapshot(db, '1.0.0');
    const target = (await populated()).db;
    const before = await listTransactions(target);
    const broken = JSON.parse(JSON.stringify(snap));
    broken.data.transactions[0].wallet_id = 'does-not-exist';
    await expect(restoreSnapshot(target, broken)).rejects.toThrow();
    expect((await listTransactions(target)).length).toBe(before.length);
  });
});

describe('exports', () => {
  const labels: ExportLabels = {
    rtl: true, title: 'المعاملات', generatedAt: 'now', period: 'Dec', summary: 'ملخص', income: 'دخل', expense: 'مصروف', net: 'صافي',
    wallets: 'المحافظ', balance: 'الرصيد', privacyNote: 'local',
    columns: { date: 'التاريخ', type: 'النوع', wallet: 'المحفظة', toWallet: 'إلى', category: 'الفئة', amount: 'المبلغ', currency: 'العملة', toAmount: 'المستلم', toCurrency: 'عملة', note: 'ملاحظة' },
    types: { expense: 'مصروف', transfer: 'تحويل' },
  };

  test('CSV has BOM, signed amounts, and neutralizes formulas', async () => {
    const db = await makeDb();
    const w = await createWallet(db, { name: 'Cash', kind: 'cash', currency: 'USD' });
    await createTransaction(db, { type: 'expense', walletId: w.id, amount: 1234, date: '2026-12-01', note: '=HYPERLINK("x")' });
    const csv = toCsv(await listTransactions(db), labels, 'ar');
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('-12.34');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });

  test('XLSX is a valid zip with RTL sheets; HTML report is RTL', async () => {
    const db = await makeDb();
    const w = await createWallet(db, { name: 'Cash', kind: 'cash', currency: 'USD' });
    await createTransaction(db, { type: 'expense', walletId: w.id, amount: 1234, date: '2026-12-01' });
    const rows = await listTransactions(db);
    const x = unzipSync(toXlsx(rows, [{ name: 'Cash', currency: 'USD', balance: -1234 }], [{ currency: 'USD', income: 0, expense: 1234 }], labels, 'ar'));
    expect(Object.keys(x)).toEqual(expect.arrayContaining(['[Content_Types].xml', 'xl/workbook.xml', 'xl/worksheets/sheet3.xml']));
    expect(strFromU8(x['xl/worksheets/sheet3.xml'])).toContain('rightToLeft="1"');
    const html = toReportHtml(rows, [], [], labels, 'ar', (m, c) => `${m} ${c}`);
    expect(html).toContain('dir="rtl"');
  });
});

describe('privacy', () => {
  /** Static guarantee: the only network call in the codebase is the opt-in exchange-rate updater. */
  test('no network APIs outside the opt-in rates module', () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = join(d, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(f)) files.push(p);
      }
    };
    walk(join(__dirname, '..', 'src'));
    const offenders = files.filter((f) => {
      const src = readFileSync(f, 'utf8');
      return /\bfetch\s*\(|XMLHttpRequest|WebSocket|axios|sendBeacon/.test(src) && !f.endsWith(join('platform', 'onlineRates.ts'));
    });
    expect(offenders).toEqual([]);
  });

  test('no analytics, ads, tracking or cloud SDKs in dependencies', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8'));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).join(' ');
    expect(deps).not.toMatch(/firebase|supabase|analytics|amplitude|mixpanel|segment|sentry|admob|ads|appsflyer|branch|onesignal|expo-updates|expo-notifications/i);
  });
});
