/**
 * Pure-JS crypto primitives (audited @noble libraries), platform independent.
 *
 * Key hierarchy:
 *   DEK (32 random bytes)  -> SQLCipher raw key for the database
 *   KEK_secret   = PBKDF2-SHA256(PIN/password, salt)   wraps DEK (AES-256-GCM)
 *   KEK_recovery = PBKDF2-SHA256(recovery code, salt)  wraps DEK (AES-256-GCM)
 *   Biometric copy of DEK lives in the OS keystore behind biometric auth.
 * The PIN/password itself is never stored; successful GCM authentication of
 * the wrapped DEK is the verification.
 */
import { gcm } from '@noble/ciphers/aes';
import { pbkdf2Async } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha2';
import { fromHex, randomBytes, toHex } from '../util';

export const KDF_ITERATIONS_SECRET = 120_000;
export const KDF_ITERATIONS_BACKUP = 150_000;

const enc = new TextEncoder();

export async function deriveKey(secret: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  return pbkdf2Async(sha256, enc.encode(secret.normalize('NFKC')), salt, { c: iterations, dkLen: 32, asyncTick: 20 });
}

export function aesGcmEncrypt(key: Uint8Array, plaintext: Uint8Array, aad?: Uint8Array): { nonce: Uint8Array; ct: Uint8Array } {
  const nonce = randomBytes(12);
  return { nonce, ct: gcm(key, nonce, aad).encrypt(plaintext) };
}

/** Throws if the key is wrong or data was tampered with. */
export function aesGcmDecrypt(key: Uint8Array, nonce: Uint8Array, ct: Uint8Array, aad?: Uint8Array): Uint8Array {
  return gcm(key, nonce, aad).decrypt(ct);
}

export interface WrappedKey {
  v: 1;
  kdf: 'pbkdf2-sha256';
  iter: number;
  salt: string;
  nonce: string;
  ct: string;
  /** What kind of secret wraps it — lets the lock screen show the right keypad. */
  kind: 'pin' | 'password' | 'recovery';
}

export async function wrapKey(dek: Uint8Array, secret: string, kind: WrappedKey['kind'], iterations = KDF_ITERATIONS_SECRET): Promise<WrappedKey> {
  const salt = randomBytes(16);
  const kek = await deriveKey(secret, salt, iterations);
  const { nonce, ct } = aesGcmEncrypt(kek, dek, enc.encode('mizan-dek-v1'));
  kek.fill(0);
  return { v: 1, kdf: 'pbkdf2-sha256', iter: iterations, salt: toHex(salt), nonce: toHex(nonce), ct: toHex(ct), kind };
}

/** Returns the DEK, or null if the secret is wrong. */
export async function unwrapKey(w: WrappedKey, secret: string): Promise<Uint8Array | null> {
  const kek = await deriveKey(secret, fromHex(w.salt), w.iter);
  try {
    return aesGcmDecrypt(kek, fromHex(w.nonce), fromHex(w.ct), enc.encode('mizan-dek-v1'));
  } catch {
    return null;
  } finally {
    kek.fill(0);
  }
}

/** SQLCipher raw-key pragma value (skips SQLCipher's own KDF; DEK is already random). */
export function sqlcipherKeyPragma(dek: Uint8Array): string {
  if (dek.length !== 32) throw new Error('bad_dek');
  return `PRAGMA key = "x'${toHex(dek)}'"`;
}

// Crockford base32 without ambiguous characters.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 25-character recovery code (125 bits), grouped as XXXXX-XXXXX-XXXXX-XXXXX-XXXXX. */
export function generateRecoveryCode(): string {
  const bytes = randomBytes(25);
  let s = '';
  for (const b of bytes) s += ALPHABET[b & 31];
  return s.match(/.{5}/g)!.join('-');
}

export function normalizeRecoveryCode(input: string): string {
  const clean = input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return clean.match(/.{1,5}/g)?.join('-') ?? '';
}

export function sha256Hex(data: Uint8Array | string): string {
  return toHex(sha256(typeof data === 'string' ? enc.encode(data) : data));
}

export function validatePin(pin: string): string | null {
  if (!/^\d{6,12}$/.test(pin)) return 'pin_format';
  if (/^(\d)\1+$/.test(pin)) return 'pin_too_simple';
  const asc = '01234567890123456789';
  const desc = '98765432109876543210';
  if (asc.includes(pin) || desc.includes(pin)) return 'pin_too_simple';
  return null;
}

export function validatePassword(pw: string): string | null {
  if (pw.length < 8) return 'password_too_short';
  if (pw.length > 128) return 'password_too_long';
  if (!/[A-Za-z؀-ۿ]/.test(pw) || !/\d/.test(pw)) return 'password_needs_letters_digits';
  return null;
}

/** Progressive delay after repeated failures; never a permanent lockout. */
export function lockoutDelayMs(failures: number): number {
  if (failures < 5) return 0;
  const steps = failures - 5; // 30s, 1m, 2m, 4m ... capped at 1h
  return Math.min(30_000 * 2 ** steps, 3_600_000);
}
