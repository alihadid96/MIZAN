import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { createCommitment, deleteCommitment, getCommitment, listAllocationCategories, updateCommitment } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { today } from '../core/util';
import { useLang, useT } from '../i18n';
import { catLabel, confirm, showError, useCategories, useSettings } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Button, Chips, Field, Screen, Select } from '../ui/components';
import { space } from '../ui/theme';

export default function CommitmentForm() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cats = useCategories('expense');
  const reserves = useDbQuery(['alloc-cats'], (db) => listAllocationCategories(db));
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('__none__');
  const [reserveId, setReserveId] = useState('__none__');
  const [currency, setCurrency] = useState(s.baseCurrency);
  const [amount, setAmount] = useState('');
  const [due, setDue] = useState(today());
  const [payee, setPayee] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!id) return;
    getCommitment(requireDb(), id).then((c) => {
      if (!c) return;
      setName(c.name); setCategoryId(c.category_id ?? '__none__'); setReserveId(c.allocation_category_id ?? '__none__'); setCurrency(c.currency);
      setAmount(toDecimalString(c.amount, c.currency)); setDue(c.due_date); setPayee(c.payee ?? ''); setNotes(c.notes ?? '');
    });
  }, [id]);

  const save = async () => {
    try {
      const input = {
        name, categoryId: categoryId === '__none__' ? null : categoryId, allocationCategoryId: reserveId === '__none__' ? null : reserveId,
        amount: parseAmount(amount, currency), currency, dueDate: due, payee, notes,
      };
      if (id) await updateCommitment(requireDb(), id, input);
      else await createCommitment(requireDb(), input);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };
  return (
    <Screen>
      <Stack.Screen options={{ title: id ? t('edit') : t('newCommitment') }} />
      <Field label={t('name')} value={name} onChangeText={setName} />
      <Chips label={t('currency')} value={currency} onChange={setCurrency} options={s.currencies.map((c) => ({ value: c, label: c }))} />
      <Field label={t('amount')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      <Field label={t('dueDate2')} value={due} onChangeText={setDue} />
      <Select label={t('category')} value={categoryId} onChange={setCategoryId} options={[{ value: '__none__', label: t('uncategorized') }, ...(cats.data ?? []).map((c) => ({ value: c.id, label: catLabel(c, lang) }))]} />
      <Select label={`${t('payFromReserve')} (${t('optional')})`} value={reserveId} onChange={setReserveId}
        options={[{ value: '__none__', label: t('none') }, ...(reserves.data ?? []).filter((r) => r.kind === 'reserve').map((r) => ({ value: r.id, label: lang === 'ar' ? r.name_ar ?? r.name : r.name }))]} />
      <Field label={t('merchant')} value={payee} onChangeText={setPayee} />
      <Field label={t('notes')} value={notes} onChangeText={setNotes} multiline />
      <Button title={t('save')} onPress={save} icon="check" />
      {id ? <Button title={t('delete')} variant="ghost" style={{ marginTop: space.sm }} onPress={() => confirm(t('delete'), name, async () => {
        try { await deleteCommitment(requireDb(), id); invalidateAll(); router.back(); } catch (e) { showError(e); }
      })} /> : null}
    </Screen>
  );
}
