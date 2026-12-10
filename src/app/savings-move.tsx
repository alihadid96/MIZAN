import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { createTransaction } from '../core/engine';
import { parseAmount } from '../core/money';
import { today } from '../core/util';
import { useT } from '../i18n';
import { showError, useWallets } from '../state/queries';
import { invalidateAll, requireDb } from '../state/session';
import { Banner, Button, Field, Screen, Select } from '../ui/components';

/** Deposit to / withdraw from / move between savings accounts. Always a transfer — never income or expense. */
export default function SavingsMove() {
  const t = useT();
  const { mode } = useLocalSearchParams<{ mode: 'in' | 'out' | 'between' }>();
  const wallets = useWallets();
  const sav = (wallets.data ?? []).filter((w) => w.kind === 'savings');
  const spend = (wallets.data ?? []).filter((w) => w.kind !== 'savings');
  const fromList = mode === 'in' ? spend : sav;
  const toList = mode === 'out' ? spend : sav;
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [received, setReceived] = useState('');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const fw = wallets.data?.find((w) => w.id === from);
  const tw = wallets.data?.find((w) => w.id === to);
  const cross = fw && tw && fw.currency !== tw.currency;

  const save = async () => {
    try {
      if (!fw || !tw) throw new Error('wallet_not_found');
      await createTransaction(requireDb(), {
        type: 'transfer', walletId: fw.id, toWalletId: tw.id, amount: parseAmount(amount, fw.currency),
        toAmount: cross ? parseAmount(received, tw.currency) : null, date, note,
      });
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };
  const title = mode === 'in' ? t('deposit') : mode === 'out' ? t('withdraw') : t('moveBetween');
  const opts = (l: typeof sav) => l.map((w) => ({ value: w.id, label: `${w.name} · ${w.currency}` }));
  return (
    <Screen>
      <Stack.Screen options={{ title }} />
      <Banner tone="info" text={t('allocationNotExpense')} />
      <Select label={t('fromWallet')} value={from} onChange={setFrom} options={opts(fromList)} />
      <Select label={t('toWallet')} value={to} onChange={setTo} options={opts(toList.filter((w) => w.id !== from))} />
      <Field label={`${t('amount')}${fw ? ` (${fw.currency})` : ''}`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      {cross && tw ? <Field label={t('receivedAmount', { c: tw.currency })} value={received} onChangeText={setReceived} keyboardType="decimal-pad" /> : null}
      <Field label={t('date')} value={date} onChangeText={setDate} />
      <Field label={`${t('note')} (${t('optional')})`} value={note} onChangeText={setNote} />
      <Button title={t('save')} onPress={save} icon="check" />
    </Screen>
  );
}
