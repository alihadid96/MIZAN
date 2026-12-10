import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { createAllocationCategory, deleteAllocationCategory, getAllocationCategory, updateAllocationCategory } from '../core/engine';
import { useLang, useT } from '../i18n';
import { catLabel, confirm, showError, useCategories, useWallets } from '../state/queries';
import { invalidateAll, requireDb } from '../state/session';
import { Button, Chips, Field, Screen, Select, ToggleRow } from '../ui/components';
import { space } from '../ui/theme';

export default function AllocationCategoryForm() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const wallets = useWallets();
  const cats = useCategories('expense');
  const [name, setName] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [kind, setKind] = useState<'savings' | 'reserve'>('reserve');
  const [walletId, setWalletId] = useState('__none__');
  const [expCat, setExpCat] = useState('__none__');
  const [archived, setArchived] = useState(false);

  useEffect(() => {
    if (!id) return;
    getAllocationCategory(requireDb(), id).then((x) => {
      if (!x) return;
      setName(x.name); setNameAr(x.name_ar ?? ''); setKind(x.kind); setWalletId(x.wallet_id ?? '__none__');
      setExpCat(x.expense_category_id ?? '__none__'); setArchived(!!x.archived);
    });
  }, [id]);

  const save = async () => {
    try {
      const input = { name: name || nameAr, nameAr: nameAr || null, kind, walletId: walletId === '__none__' ? null : walletId, expenseCategoryId: expCat === '__none__' ? null : expCat };
      if (id) await updateAllocationCategory(requireDb(), id, { ...input, archived });
      else await createAllocationCategory(requireDb(), input);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  const savingsWallets = (wallets.data ?? []).filter((w) => w.kind === 'savings');
  return (
    <Screen>
      <Stack.Screen options={{ title: id ? t('edit') : t('newAllocationCategory') }} />
      <Field label={t('nameAr')} value={nameAr} onChangeText={setNameAr} />
      <Field label={`${t('name')} (English)`} value={name} onChangeText={setName} />
      <Chips value={kind} onChange={setKind} options={[{ value: 'savings', label: t('kind_savings_alloc') }, { value: 'reserve', label: t('kind_reserve_alloc') }]} />
      {kind === 'savings' ? (
        <>
          <Select label={t('savingsWallet')} value={walletId} onChange={setWalletId} options={[{ value: '__none__', label: t('none') }, ...savingsWallets.map((w) => ({ value: w.id, label: `${w.name} · ${w.currency}` }))]} />
          <Button title={t('newSavingsAccount')} variant="ghost" icon="plus" onPress={() => router.push({ pathname: '/wallet-form', params: { kind: 'savings' } })} />
        </>
      ) : (
        <Select label={t('linkedExpenseCategory')} value={expCat} onChange={setExpCat} options={[{ value: '__none__', label: t('none') }, ...(cats.data ?? []).map((c) => ({ value: c.id, label: catLabel(c, lang) }))]} />
      )}
      {id ? <ToggleRow label={t('archive')} value={archived} onChange={setArchived} /> : null}
      <Button title={t('save')} onPress={save} icon="check" />
      {id ? <Button title={t('delete')} variant="ghost" style={{ marginTop: space.sm }} onPress={() => confirm(t('delete'), name, async () => {
        try { await deleteAllocationCategory(requireDb(), id); invalidateAll(); router.back(); } catch (e) { showError(e); }
      })} /> : null}
    </Screen>
  );
}
