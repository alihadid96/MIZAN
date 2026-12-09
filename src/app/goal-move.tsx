import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { contribute, getGoal, withdraw } from '../core/engine';
import { parseAmount } from '../core/money';
import { today } from '../core/util';
import { useT } from '../i18n';
import { showError, useWallets } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Button, Field, Screen, Select, T } from '../ui/components';

export default function GoalMove() {
  const t = useT();
  const { id, mode } = useLocalSearchParams<{ id: string; mode: 'in' | 'out' }>();
  const goal = useDbQuery(['goal', id], (db) => getGoal(db, id));
  const wallets = useWallets();
  const [other, setOther] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [received, setReceived] = useState('');
  const [date, setDate] = useState(today());

  const gw = wallets.data?.find((w) => w.id === goal.data?.wallet_id);
  const ow = wallets.data?.find((w) => w.id === other);
  const src = mode === 'in' ? ow : gw;
  const dst = mode === 'in' ? gw : ow;
  const cross = src && dst && src.currency !== dst.currency;

  const save = async () => {
    try {
      if (!src || !dst) throw new Error('wallet_not_found');
      const a = parseAmount(amount, src.currency);
      const opts = { receivedAmount: cross ? parseAmount(received, dst.currency) : undefined };
      if (mode === 'in') await contribute(requireDb(), id, src.id, a, date, opts);
      else await withdraw(requireDb(), id, dst.id, a, date, opts);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: mode === 'in' ? t('contribute') : t('withdraw') }} />
      <T weight="700" size={17} style={{ marginBottom: 12 }}>{goal.data?.name}</T>
      <Select
        label={mode === 'in' ? t('sourceWallet') : t('destWallet')}
        value={other}
        onChange={setOther}
        options={(wallets.data ?? []).filter((w) => w.id !== gw?.id).map((w) => ({ value: w.id, label: `${w.name} · ${w.currency}` }))}
      />
      <Field label={`${t('amount')}${src ? ` (${src.currency})` : ''}`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      {cross && dst ? <Field label={t('receivedAmount', { c: dst.currency })} value={received} onChangeText={setReceived} keyboardType="decimal-pad" /> : null}
      <Field label={t('date')} value={date} onChangeText={setDate} />
      <Button title={t('save')} onPress={save} icon="check" />
    </Screen>
  );
}
