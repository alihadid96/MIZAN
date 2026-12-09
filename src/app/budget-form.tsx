import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { createBudget, deleteBudget, updateBudget, type Budget } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { useLang, useT } from '../i18n';
import { catLabel, confirm, showError, useCategories, useSettings } from '../state/queries';
import { invalidateAll, requireDb } from '../state/session';
import { Button, Chips, Field, Screen, Select, ToggleRow } from '../ui/components';
import { space } from '../ui/theme';

export default function BudgetForm() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cats = useCategories('expense');
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState<string>('__all__');
  const [currency, setCurrency] = useState(s.baseCurrency);
  const [amount, setAmount] = useState('');
  const [period, setPeriod] = useState<Budget['period']>('monthly');
  const [rollover, setRollover] = useState(false);

  useEffect(() => {
    if (!id) return;
    requireDb().first<Budget>('SELECT * FROM budgets WHERE id=?', [id]).then((b) => {
      if (!b) return;
      setName(b.name);
      setCategoryId(b.category_id ?? '__all__');
      setCurrency(b.currency);
      setAmount(toDecimalString(b.amount, b.currency));
      setPeriod(b.period);
      setRollover(!!b.rollover);
    });
  }, [id]);

  const save = async () => {
    try {
      const input = { name, categoryId: categoryId === '__all__' ? null : categoryId, currency, amount: parseAmount(amount, currency), period, rollover };
      if (id) await updateBudget(requireDb(), id, input);
      else await createBudget(requireDb(), input);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Screen>
      <Field label={t('name')} value={name} onChangeText={setName} />
      <Select label={t('category')} value={categoryId} onChange={setCategoryId} options={[{ value: '__all__', label: t('allExpenses') }, ...(cats.data ?? []).map((c) => ({ value: c.id, label: catLabel(c, lang) }))]} />
      <Chips label={t('currency')} value={currency} onChange={setCurrency} options={s.currencies.map((c) => ({ value: c, label: c }))} />
      <Field label={t('amount')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      <Chips label={t('period')} value={period} onChange={setPeriod} options={(['weekly', 'monthly', 'yearly'] as const).map((p) => ({ value: p, label: t(`period_${p}`) }))} />
      <ToggleRow label={t('rollover')} value={rollover} onChange={setRollover} />
      <Button title={t('save')} onPress={save} icon="check" />
      {id ? (
        <Button title={t('delete')} variant="ghost" style={{ marginTop: space.sm }} onPress={() => confirm(t('delete'), name, async () => { await deleteBudget(requireDb(), id); invalidateAll(); router.back(); })} />
      ) : null}
    </Screen>
  );
}
