import { Alert } from 'react-native';
import { listCategories, listWallets, type Category } from '../core/engine';
import { errorMessage, useLang, type Lang } from '../i18n';
import { useDbQuery, useSession } from './session';

export const useWallets = (includeArchived = false) => useDbQuery(['wallets', includeArchived], (db) => listWallets(db, { includeArchived }));
export const useCategories = (type?: 'income' | 'expense') => useDbQuery(['categories', type ?? 'all'], (db) => listCategories(db, type));

export function useSettings() {
  return useSession((s) => s.settings)!;
}

export function catLabel(c: Pick<Category, 'name' | 'name_ar'> | { name: string | null; name_ar: string | null }, lang: Lang): string {
  return (lang === 'ar' ? c.name_ar || c.name : c.name) ?? '';
}

export function showError(e: unknown) {
  const lang = useLang.getState().lang;
  Alert.alert(lang === 'ar' ? 'خطأ' : 'Error', errorMessage(lang, e));
}

export function confirm(title: string, message: string, onYes: () => void, destructive = true) {
  const lang = useLang.getState().lang;
  Alert.alert(title, message, [
    { text: lang === 'ar' ? 'إلغاء' : 'Cancel', style: 'cancel' },
    { text: lang === 'ar' ? 'تأكيد' : 'Confirm', style: destructive ? 'destructive' : 'default', onPress: onYes },
  ]);
}
