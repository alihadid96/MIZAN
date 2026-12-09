import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { createGoal, deleteGoal, getGoal, updateGoal } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { useT } from '../i18n';
import { confirm, showError, useWallets } from '../state/queries';
import { invalidateAll, requireDb } from '../state/session';
import { Button, Field, Screen, Select } from '../ui/components';
import { space } from '../ui/theme';

export default function GoalForm() {
  const t = useT();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const wallets = useWallets();
  const [name, setName] = useState('');
  const [walletId, setWalletId] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const [date, setDate] = useState('');

  useEffect(() => {
    if (!id) return;
    getGoal(requireDb(), id).then(async (g) => {
      if (!g) return;
      const w = await requireDb().first<{ currency: string }>('SELECT currency FROM wallets WHERE id=?', [g.wallet_id]);
      setName(g.name);
      setWalletId(g.wallet_id);
      setTarget(toDecimalString(g.target_amount, w?.currency ?? 'USD'));
      setDate(g.target_date ?? '');
    });
  }, [id]);

  const wallet = wallets.data?.find((w) => w.id === walletId);
  const save = async () => {
    try {
      if (!wallet) throw new Error('wallet_not_found');
      const input = { name, walletId: wallet.id, targetAmount: parseAmount(target, wallet.currency), targetDate: date || null };
      if (id) await updateGoal(requireDb(), id, input);
      else await createGoal(requireDb(), input);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Screen>
      <Field label={t('name')} value={name} onChangeText={setName} />
      <Select label={t('goalWallet')} value={walletId} onChange={setWalletId} options={(wallets.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.currency}`, subtitle: t(`kind_${w.kind}`) }))} />
      <Field label={`${t('target')}${wallet ? ` (${wallet.currency})` : ''}`} value={target} onChangeText={setTarget} keyboardType="decimal-pad" />
      <Field label={`${t('targetDate')} (${t('optional')})`} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
      <Button title={t('save')} onPress={save} icon="check" />
      {id ? <Button title={t('delete')} variant="ghost" style={{ marginTop: space.sm }} onPress={() => confirm(t('delete'), name, async () => { await deleteGoal(requireDb(), id); invalidateAll(); router.back(); })} /> : null}
    </Screen>
  );
}
