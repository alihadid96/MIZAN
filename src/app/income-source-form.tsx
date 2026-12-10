import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { createIncomeSource, deleteIncomeSource, FREQUENCIES, getIncomeSource, SOURCE_TYPES, updateIncomeSource, type SourceType } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { today } from '../core/util';
import { useT } from '../i18n';
import { confirm, showError, useSettings, useWallets } from '../state/queries';
import { invalidateAll, requireDb } from '../state/session';
import { Button, Chips, Field, Screen, Select, ToggleRow } from '../ui/components';
import { space } from '../ui/theme';

export default function SourceForm() {
  const t = useT();
  const s = useSettings();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const wallets = useWallets();
  const [name, setName] = useState('');
  const [type, setType] = useState<SourceType>('employment');
  const [payer, setPayer] = useState('');
  const [currency, setCurrency] = useState(s.baseCurrency);
  const [expected, setExpected] = useState('');
  const [frequency, setFrequency] = useState<(typeof FREQUENCIES)[number]>('monthly');
  const [day, setDay] = useState('');
  const [walletId, setWalletId] = useState('__none__');
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [active, setActive] = useState(true);

  useEffect(() => {
    if (!id) return;
    getIncomeSource(requireDb(), id).then((x) => {
      if (!x) return;
      setName(x.name); setType(x.type); setPayer(x.payer ?? ''); setCurrency(x.currency);
      setExpected(x.expected_amount ? toDecimalString(x.expected_amount, x.currency) : ''); setFrequency(x.frequency);
      setDay(x.payment_day ? String(x.payment_day) : ''); setWalletId(x.wallet_id ?? '__none__'); setStart(x.start_date);
      setEnd(x.end_date ?? ''); setDescription(x.description ?? ''); setNotes(x.notes ?? ''); setActive(!!x.active);
    });
  }, [id]);

  const save = async () => {
    try {
      const input = {
        name, type, payer: payer || null, currency, expectedAmount: expected ? parseAmount(expected, currency) : null, frequency,
        paymentDay: day ? parseInt(day, 10) : null, walletId: walletId === '__none__' ? null : walletId, startDate: start, endDate: end || null,
        description, notes, active,
      };
      if (id) await updateIncomeSource(requireDb(), id, input);
      else await createIncomeSource(requireDb(), input);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: id ? t('editSource') : t('newSource') }} />
      <Field label={t('name')} value={name} onChangeText={setName} placeholder="Job A / Website project" />
      <Chips label={t('sourceType')} value={type} onChange={setType} options={SOURCE_TYPES.map((x) => ({ value: x, label: t(`src_${x}`) }))} />
      <Field label={t('payer')} value={payer} onChangeText={setPayer} />
      <Chips label={t('currency')} value={currency} onChange={setCurrency} options={s.currencies.map((c) => ({ value: c, label: c }))} />
      <Field label={`${t('expectedAmount')} (${t('optional')})`} value={expected} onChangeText={setExpected} keyboardType="decimal-pad" hint={t('expectedNotCash')} />
      <Chips label={t('frequency')} value={frequency} onChange={setFrequency} options={FREQUENCIES.map((f) => ({ value: f, label: t(`freq_${f}`) }))} />
      <Field label={t('paymentDay')} value={day} onChangeText={setDay} keyboardType="number-pad" />
      <Select label={t('depositWallet')} value={walletId} onChange={setWalletId} options={[{ value: '__none__', label: t('none') }, ...(wallets.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.currency}` }))]} />
      <Field label={t('startDate')} value={start} onChangeText={setStart} />
      <Field label={`${t('endDate')} (${t('optional')})`} value={end} onChangeText={setEnd} placeholder="YYYY-MM-DD" />
      <Field label={t('description')} value={description} onChangeText={setDescription} />
      <Field label={t('notes')} value={notes} onChangeText={setNotes} multiline />
      <ToggleRow label={t('active')} value={active} onChange={setActive} />
      <Button title={t('save')} onPress={save} icon="check" />
      {id ? (
        <Button title={t('delete')} variant="ghost" style={{ marginTop: space.sm }} onPress={() => confirm(t('delete'), name, async () => {
          try { await deleteIncomeSource(requireDb(), id); invalidateAll(); router.back(); } catch (e) { showError(e); }
        })} />
      ) : null}
    </Screen>
  );
}
