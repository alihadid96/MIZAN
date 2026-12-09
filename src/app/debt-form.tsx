import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { createDebt, getDebt, updateDebt, type Debt } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { today } from '../core/util';
import { useT } from '../i18n';
import { showError, useSettings, useWallets } from '../state/queries';
import { invalidateAll, requireDb } from '../state/session';
import { Button, Chips, Field, Screen, Select } from '../ui/components';

export default function DebtForm() {
  const t = useT();
  const s = useSettings();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const wallets = useWallets();
  const [direction, setDirection] = useState<Debt['direction']>('i_owe');
  const [person, setPerson] = useState('');
  const [currency, setCurrency] = useState(s.baseCurrency);
  const [opening, setOpening] = useState('');
  const [cashWallet, setCashWallet] = useState<string>('__none__');
  const [cashAmount, setCashAmount] = useState('');
  const [start, setStart] = useState(today());
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!id) return;
    getDebt(requireDb(), id).then((d) => {
      if (!d) return;
      setDirection(d.direction);
      setPerson(d.counterparty);
      setCurrency(d.currency);
      setOpening(d.opening_amount ? toDecimalString(d.opening_amount, d.currency) : '');
      setStart(d.start_date);
      setDue(d.due_date ?? '');
      setNote(d.note ?? '');
    });
  }, [id]);

  const save = async () => {
    try {
      const input = { direction, counterparty: person, currency, openingAmount: opening ? parseAmount(opening, currency) : 0, startDate: start, dueDate: due || null, note };
      if (id) await updateDebt(requireDb(), id, input);
      else {
        const move = cashWallet !== '__none__' && cashAmount ? { walletId: cashWallet, amount: parseAmount(cashAmount, currency) } : undefined;
        await createDebt(requireDb(), input, move);
      }
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  const sameCurrencyWallets = (wallets.data ?? []).filter((w) => w.currency === currency);
  return (
    <Screen>
      <Chips label={t('direction')} value={direction} onChange={setDirection} options={[{ value: 'i_owe', label: t('dir_i_owe') }, { value: 'owed_to_me', label: t('dir_owed_to_me') }]} />
      <Field label={t('counterparty')} value={person} onChangeText={setPerson} />
      {!id ? <Chips label={t('currency')} value={currency} onChange={setCurrency} options={s.currencies.map((c) => ({ value: c, label: c }))} /> : null}
      {!id ? (
        <>
          <Select label={t('cashNow')} value={cashWallet} onChange={setCashWallet} options={[{ value: '__none__', label: t('none') }, ...sameCurrencyWallets.map((w) => ({ value: w.id, label: w.name }))]} />
          {cashWallet !== '__none__' ? <Field label={`${t('amount')} (${currency})`} value={cashAmount} onChangeText={setCashAmount} keyboardType="decimal-pad" /> : null}
        </>
      ) : null}
      <Field label={`${t('openingDebt')} (${currency})`} value={opening} onChangeText={setOpening} keyboardType="decimal-pad" />
      <Field label={t('startDate')} value={start} onChangeText={setStart} />
      <Field label={`${t('dueDate')} (${t('optional')})`} value={due} onChangeText={setDue} placeholder="YYYY-MM-DD" />
      <Field label={`${t('note')} (${t('optional')})`} value={note} onChangeText={setNote} multiline />
      <Button title={t('save')} onPress={save} icon="check" />
    </Screen>
  );
}
