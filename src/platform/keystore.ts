/**
 * Thin wrapper over expo-secure-store (Android Keystore / iOS Keychain).
 * Holds only key material and small device preferences — never financial data.
 */
import * as SecureStore from 'expo-secure-store';

const OPTS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const KEYS = {
  wrapSecret: 'mizan.wrap.secret',
  wrapRecovery: 'mizan.wrap.recovery',
  bioDek: 'mizan.dek.bio',
  failures: 'mizan.auth.failures',
  uiPrefs: 'mizan.ui.prefs',
  backupKey: 'mizan.backup.key',
  backupDir: 'mizan.backup.dir',
  installId: 'mizan.install.id',
} as const;

export async function getJson<T>(key: string): Promise<T | null> {
  const v = await SecureStore.getItemAsync(key, OPTS);
  if (v == null) return null;
  try {
    return JSON.parse(v) as T;
  } catch {
    return null;
  }
}

export async function setJson(key: string, value: unknown): Promise<void> {
  await SecureStore.setItemAsync(key, JSON.stringify(value), OPTS);
}

export async function remove(key: string): Promise<void> {
  await SecureStore.deleteItemAsync(key, OPTS);
}

export async function removeBio(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(KEYS.bioDek, { ...OPTS, requireAuthentication: true });
  } catch {
    /* already gone */
  }
}

/** Stores the DEK behind OS biometric authentication (hardware-backed where available). */
export async function setBioDek(hex: string, prompt: string): Promise<void> {
  await SecureStore.setItemAsync(KEYS.bioDek, hex, {
    keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
    requireAuthentication: true,
    authenticationPrompt: prompt,
  });
}

/**
 * Triggers the system biometric prompt. Returns:
 *  - the DEK hex on success,
 *  - 'invalidated' if biometrics changed (key destroyed by the OS),
 *  - 'cancelled' on user cancel / failure.
 */
export async function getBioDek(prompt: string): Promise<string | 'invalidated' | 'cancelled'> {
  try {
    const v = await SecureStore.getItemAsync(KEYS.bioDek, {
      keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
      requireAuthentication: true,
      authenticationPrompt: prompt,
    });
    return v ?? 'invalidated';
  } catch {
    return 'cancelled';
  }
}

export function biometricStorageSupported(): boolean {
  try {
    return SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}

/** Non-financial preferences needed before unlock (lock screen language/theme/biometric button). */
export interface UiPrefs {
  language: 'ar' | 'en';
  theme: 'system' | 'light' | 'dark';
  bioEnabled: boolean;
}

export const DEFAULT_UI_PREFS: UiPrefs = { language: 'ar', theme: 'system', bioEnabled: false };

export async function getUiPrefs(): Promise<UiPrefs> {
  return { ...DEFAULT_UI_PREFS, ...((await getJson<Partial<UiPrefs>>(KEYS.uiPrefs)) ?? {}) };
}

export async function patchUiPrefs(p: Partial<UiPrefs>): Promise<UiPrefs> {
  const next = { ...(await getUiPrefs()), ...p };
  await setJson(KEYS.uiPrefs, next);
  return next;
}
