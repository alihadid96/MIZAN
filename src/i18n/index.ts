import { I18nManager } from 'react-native';
import { create } from 'zustand';
import { ar } from './ar';
import { en, type Dict } from './en';

export type Lang = 'ar' | 'en';
export type TKey = keyof Dict;
const dicts: Record<Lang, Dict> = { ar, en };

export const useLang = create<{ lang: Lang; setLang: (l: Lang) => void }>((set) => ({
  lang: 'ar',
  setLang: (lang) => set({ lang }),
}));

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const d = dicts[lang] as Record<string, string>;
  let s = d[key] ?? (en as Record<string, string>)[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export function useT() {
  const lang = useLang((s) => s.lang);
  return (key: TKey | string, vars?: Record<string, string | number>) => translate(lang, key, vars);
}

/** Translates an error (FinanceError/MoneyError/BackupError code or ZodError) into a message. */
export function errorMessage(lang: Lang, e: unknown): string {
  const anyE = e as { code?: string; message?: string; issues?: { message: string }[] };
  if (anyE?.issues?.length) return translate(lang, anyE.issues[0].message);
  const code = anyE?.code ?? anyE?.message ?? 'unknown_error';
  const msg = translate(lang, code);
  return msg === code && !(code in (en as object)) ? translate(lang, 'unknown_error') : msg;
}

/** Applies layout direction. Changing it needs an app reload (handled by caller). */
export function applyDirection(lang: Lang): boolean {
  const rtl = lang === 'ar';
  I18nManager.allowRTL(true);
  if (I18nManager.isRTL !== rtl) {
    I18nManager.forceRTL(rtl);
    return true;
  }
  return false;
}
