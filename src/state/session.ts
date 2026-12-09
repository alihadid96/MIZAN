import { QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import { create } from 'zustand';
import type { Db } from '../core/db/types';
import { getSettings, updateSettings, type Settings } from '../core/engine';
import { useLang } from '../i18n';
import * as auth from '../platform/auth';
import { patchUiPrefs } from '../platform/keystore';
import { useThemePref } from '../ui/theme';

export type Status = 'boot' | 'setup' | 'locked' | 'unlocked';

interface SessionState {
  status: Status;
  db: Db | null;
  settings: Settings | null;
  /** Set after unlocking with the recovery code: user must choose a new PIN/password. */
  mustResetSecret: boolean;
  /** Set right after first-launch setup so the recovery code is shown once. */
  pendingRecoveryCode: string | null;
  setStatus: (s: Status) => void;
  unlocked: (db: Db, opts?: { mustResetSecret?: boolean; recoveryCode?: string }) => Promise<void>;
  lock: () => Promise<void>;
  setSettings: (patch: Partial<Settings>) => Promise<Settings>;
  reloadSettings: () => Promise<void>;
  clearRecoveryCode: () => void;
  clearMustReset: () => void;
}

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: Infinity, gcTime: 5 * 60_000, retry: false, networkMode: 'always' }, mutations: { networkMode: 'always' } },
});

export const useSession = create<SessionState>((set, get) => ({
  status: 'boot',
  db: null,
  settings: null,
  mustResetSecret: false,
  pendingRecoveryCode: null,
  setStatus: (status) => set({ status }),
  async unlocked(db, opts) {
    await auth.syncBiometricFlag(db);
    const settings = await getSettings(db);
    set({ db, settings, status: 'unlocked', mustResetSecret: !!opts?.mustResetSecret, pendingRecoveryCode: opts?.recoveryCode ?? null });
    queryClient.clear();
  },
  async lock() {
    set({ db: null, status: 'locked', mustResetSecret: false });
    queryClient.clear(); // drop any decrypted data held in memory
    await auth.lock();
  },
  async setSettings(patch) {
    const db = get().db;
    if (!db) throw new Error('locked');
    const s = await updateSettings(db, patch);
    set({ settings: s });
    if (patch.language || patch.theme) await patchUiPrefs({ language: s.language, theme: s.theme });
    if (patch.theme) useThemePref.getState().setPref(s.theme);
    if (patch.language) useLang.getState().setLang(s.language);
    invalidateAll();
    return s;
  },
  async reloadSettings() {
    const db = get().db;
    if (db) set({ settings: await getSettings(db) });
  },
  clearRecoveryCode: () => set({ pendingRecoveryCode: null }),
  clearMustReset: () => set({ mustResetSecret: false }),
}));

export function invalidateAll() {
  queryClient.invalidateQueries({ queryKey: ['m'] });
}

/** Query against the unlocked database. Key is automatically namespaced. */
export function useDbQuery<T>(key: unknown[], fn: (db: Db) => Promise<T>) {
  const db = useSession((s) => s.db);
  return useQuery({ queryKey: ['m', ...key], queryFn: () => fn(db!), enabled: !!db });
}

/** Mutation that refreshes all data views on success. */
export function useDbMutation<A, R>(fn: (db: Db, arg: A) => Promise<R>) {
  return useMutation({
    mutationFn: async (arg: A) => {
      const db = useSession.getState().db;
      if (!db) throw new Error('locked');
      return fn(db, arg);
    },
    onSuccess: () => invalidateAll(),
  });
}

export function requireDb(): Db {
  const db = useSession.getState().db;
  if (!db) throw new Error('locked');
  return db;
}
