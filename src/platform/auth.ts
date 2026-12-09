/**
 * Local authentication & key management.
 *
 *  setup()            first launch: creates DEK, wraps it with PIN/password and a recovery code
 *  unlockWithSecret() PIN/password -> DEK -> opens SQLCipher DB
 *  unlockWithBiometric() OS biometric prompt releases DEK from Keystore/Keychain
 *  unlockWithRecovery() recovery code -> DEK, then the user must set a new PIN/password
 *
 * Failures are counted in secure storage (survive restarts) with a growing
 * delay, but there is no wipe and no permanent lockout.
 */
import * as LocalAuthentication from 'expo-local-authentication';
import type { Db } from '../core/db/types';
import { getSettings, updateSettings } from '../core/engine';
import {
  generateRecoveryCode, lockoutDelayMs, normalizeRecoveryCode, unwrapKey, wrapKey, type WrappedKey,
} from '../core/security/crypto';
import { fromHex, randomBytes, toHex } from '../core/util';
import { closeDatabase, databaseExists, deleteDatabaseFiles, openEncryptedDatabase } from './database';
import * as ks from './keystore';

export type SecretKind = 'pin' | 'password';

interface Failures {
  count: number;
  last: number;
}

export async function isSetUp(): Promise<boolean> {
  const w = await ks.getJson<WrappedKey>(ks.KEYS.wrapSecret);
  if (w && !databaseExists()) {
    // iOS keeps Keychain items across reinstall while the DB is gone: start clean.
    await resetKeys();
    return false;
  }
  return w != null;
}

export async function secretKind(): Promise<SecretKind> {
  const w = await ks.getJson<WrappedKey>(ks.KEYS.wrapSecret);
  return w?.kind === 'password' ? 'password' : 'pin';
}

async function resetKeys() {
  await ks.patchUiPrefs({ bioEnabled: false });
  for (const k of Object.values(ks.KEYS)) {
    if (k === ks.KEYS.uiPrefs) continue;
    await ks.remove(k).catch(() => undefined);
  }
  await ks.removeBio();
}

/** First-launch setup. Returns the recovery code to show the user ONCE. */
export async function setup(secret: string, kind: SecretKind): Promise<{ db: Db; recoveryCode: string }> {
  if (databaseExists()) await deleteDatabaseFiles();
  await resetKeys();
  const dek = randomBytes(32);
  const recoveryCode = generateRecoveryCode();
  await ks.setJson(ks.KEYS.wrapSecret, await wrapKey(dek, secret, kind));
  await ks.setJson(ks.KEYS.wrapRecovery, await wrapKey(dek, recoveryCode, 'recovery'));
  const db = await openEncryptedDatabase(dek);
  dek.fill(0);
  return { db, recoveryCode };
}

export async function lockoutRemainingMs(): Promise<number> {
  const f = await ks.getJson<Failures>(ks.KEYS.failures);
  if (!f) return 0;
  return Math.max(0, f.last + lockoutDelayMs(f.count) - Date.now());
}

async function recordFailure(): Promise<number> {
  const f = (await ks.getJson<Failures>(ks.KEYS.failures)) ?? { count: 0, last: 0 };
  const next = { count: f.count + 1, last: Date.now() };
  await ks.setJson(ks.KEYS.failures, next);
  return next.count;
}

async function clearFailures() {
  await ks.remove(ks.KEYS.failures).catch(() => undefined);
}

export type UnlockResult = { ok: true; db: Db } | { ok: false; reason: 'wrong' | 'locked_out' | 'cancelled' | 'bio_invalidated' | 'error'; waitMs?: number; failures?: number };

export async function unlockWithSecret(secret: string): Promise<UnlockResult> {
  const wait = await lockoutRemainingMs();
  if (wait > 0) return { ok: false, reason: 'locked_out', waitMs: wait };
  const w = await ks.getJson<WrappedKey>(ks.KEYS.wrapSecret);
  if (!w) return { ok: false, reason: 'error' };
  const dek = await unwrapKey(w, secret);
  if (!dek) {
    const failures = await recordFailure();
    return { ok: false, reason: 'wrong', failures, waitMs: lockoutDelayMs(failures) };
  }
  try {
    const db = await openEncryptedDatabase(dek);
    await clearFailures();
    return { ok: true, db };
  } finally {
    dek.fill(0);
  }
}

export async function biometricAvailability(): Promise<{ available: boolean; types: LocalAuthentication.AuthenticationType[] }> {
  try {
    const hw = await LocalAuthentication.hasHardwareAsync();
    const enrolled = hw && (await LocalAuthentication.isEnrolledAsync());
    const types = hw ? await LocalAuthentication.supportedAuthenticationTypesAsync() : [];
    return { available: !!enrolled && ks.biometricStorageSupported(), types };
  } catch {
    return { available: false, types: [] };
  }
}

export async function unlockWithBiometric(prompt: string): Promise<UnlockResult> {
  const r = await ks.getBioDek(prompt);
  if (r === 'cancelled') return { ok: false, reason: 'cancelled' };
  if (r === 'invalidated') {
    // Fingerprints/face changed: the OS destroyed the key. Fall back to PIN.
    await ks.removeBio();
    await ks.patchUiPrefs({ bioEnabled: false });
    return { ok: false, reason: 'bio_invalidated' };
  }
  const dek = fromHex(r);
  try {
    const db = await openEncryptedDatabase(dek);
    await clearFailures();
    return { ok: true, db };
  } catch {
    return { ok: false, reason: 'error' };
  } finally {
    dek.fill(0);
  }
}

/** DEK held in memory only between a recovery-code unlock and the forced reset. */
let pendingResetDek: Uint8Array | null = null;

/** Recovery: returns an open DB; the UI must then force a new PIN/password via resetSecretAfterRecovery. */
export async function unlockWithRecovery(code: string): Promise<UnlockResult> {
  const wait = await lockoutRemainingMs();
  if (wait > 0) return { ok: false, reason: 'locked_out', waitMs: wait };
  const w = await ks.getJson<WrappedKey>(ks.KEYS.wrapRecovery);
  if (!w) return { ok: false, reason: 'error' };
  const dek = await unwrapKey(w, normalizeRecoveryCode(code));
  if (!dek) {
    const failures = await recordFailure();
    return { ok: false, reason: 'wrong', failures, waitMs: lockoutDelayMs(failures) };
  }
  try {
    const db = await openEncryptedDatabase(dek);
    await clearFailures();
    pendingResetDek = dek.slice();
    return { ok: true, db };
  } finally {
    dek.fill(0);
  }
}

/**
 * Sets the new PIN/password after a recovery unlock and issues a NEW recovery
 * code (the used one is retired). Biometric copy is dropped; re-enable in Settings.
 */
export async function resetSecretAfterRecovery(secret: string, kind: SecretKind): Promise<string | null> {
  if (!pendingResetDek) return null;
  const dek = pendingResetDek;
  pendingResetDek = null;
  const code = generateRecoveryCode();
  await ks.setJson(ks.KEYS.wrapSecret, await wrapKey(dek, secret, kind));
  await ks.setJson(ks.KEYS.wrapRecovery, await wrapKey(dek, code, 'recovery'));
  dek.fill(0);
  await ks.removeBio();
  await ks.patchUiPrefs({ bioEnabled: false });
  return code;
}

async function dekFrom(kind: 'secret' | 'recovery', value: string): Promise<Uint8Array | null> {
  const w = await ks.getJson<WrappedKey>(kind === 'secret' ? ks.KEYS.wrapSecret : ks.KEYS.wrapRecovery);
  if (!w) return null;
  return unwrapKey(w, kind === 'recovery' ? normalizeRecoveryCode(value) : value);
}

/** Change PIN/password: requires the current secret (or recovery code). */
export async function changeSecret(
  proof: { kind: 'secret' | 'recovery'; value: string },
  next: string,
  nextKind: SecretKind,
): Promise<boolean> {
  const dek = await dekFrom(proof.kind, proof.value);
  if (!dek) {
    await recordFailure();
    return false;
  }
  await ks.setJson(ks.KEYS.wrapSecret, await wrapKey(dek, next, nextKind));
  dek.fill(0);
  await clearFailures();
  return true;
}

/** Issues a new recovery code (invalidating the old one). Requires the current secret. */
export async function regenerateRecoveryCode(currentSecret: string): Promise<string | null> {
  const dek = await dekFrom('secret', currentSecret);
  if (!dek) return null;
  const code = generateRecoveryCode();
  await ks.setJson(ks.KEYS.wrapRecovery, await wrapKey(dek, code, 'recovery'));
  dek.fill(0);
  return code;
}

export async function enableBiometric(db: Db, currentSecret: string, prompt: string): Promise<'ok' | 'wrong' | 'unavailable' | 'cancelled'> {
  const av = await biometricAvailability();
  if (!av.available) return 'unavailable';
  const dek = await dekFrom('secret', currentSecret);
  if (!dek) return 'wrong';
  try {
    await ks.setBioDek(toHex(dek), prompt);
  } catch {
    return 'cancelled';
  } finally {
    dek.fill(0);
  }
  await updateSettings(db, { biometricEnabled: true });
  await ks.patchUiPrefs({ bioEnabled: true });
  return 'ok';
}

export async function disableBiometric(db: Db): Promise<void> {
  await ks.removeBio();
  await updateSettings(db, { biometricEnabled: false });
  await ks.patchUiPrefs({ bioEnabled: false });
}

export async function lock(): Promise<void> {
  pendingResetDek?.fill(0);
  pendingResetDek = null;
  await closeDatabase();
}

/** Erase everything on this device (explicit user action only). */
export async function eraseAll(): Promise<void> {
  await deleteDatabaseFiles();
  await resetKeys();
}

/** Keeps the device flag and the DB setting consistent after unlock/restore. */
export async function syncBiometricFlag(db: Db): Promise<void> {
  const prefs = await ks.getUiPrefs();
  const s = await getSettings(db);
  if (s.biometricEnabled !== prefs.bioEnabled) await updateSettings(db, { biometricEnabled: prefs.bioEnabled });
}
