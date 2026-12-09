import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { debtOutstanding, deleteDebt, getDebt, increaseDebt, listTransactions, repay } from '../../core/engine';
import { parseAmount } from '../../core/money';
import { today } from '../../core/util';
import { useT } from '../../i18n';
import { confirm, showError, useWallets } from '../../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../../state/session';
import { Button, Card, Chips, Field, Money, Row, Screen, SectionTitle, Select, T } from '../../ui/components';
import { TxItem } from '../../ui/TxItem';
import { space, useColors } from '../../ui/theme';

export default function DebtDetail() {
  const t = useT();
  const c = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const d = useDbQuery(['debt', id], async (db) => {
    const x = await getDebt(db, id);
    return x ? { ...x, outstanding: await debtOutstanding(db, x) } : null;
  });
  const txs = useDbQuery(['tx', 'debt', id], (db) => listTransactions(db, { debtId: id }));
  const wallets = useWallets();
  const [mode, setMode] = useState<'repay' | 'increase'>('repay');
  const [walletId, setWalletId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today());

  if (!d.data) return <Screen><T>…</T></Screen>;
  const debt = d.data;
  const ws = (wallets.data ?? []).filter((w) => w.currency === debt.currency);

  const save = async () => {
    try {
      if (!walletId) throw new Error('wallet_not_found');
      const a = parseAmount(amount, debt.currency);
      if (mode === 'repay') await repay(requireDb(), id, walletId, a, date);
      else await increaseDebt(requireDb(), id, walletId, a, date);
      setAmount('');
      invalidateAll();
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: debt.counterparty }} />
      <Card>
        <T muted>{t(`dir_${debt.direction}`)} · {t('outstanding')}</T>
        <Money minor={debt.outstanding} currency={debt.currency} size={28} weight="800" color={debt.direction === 'i_owe' ? c.expense : c.income} />
        {debt.due_date ? <T muted size={12}>{t('dueDate')}: {debt.due_date}</T> : null}
        {debt.note ? <T size={13} style={{ marginTop: 4 }}>{debt.note}</T> : null}
      </Card>
      {!debt.closed ? (
        <Card>
          <Chips value={mode} onChange={setMode} options={[{ value: 'repay', label: t('repay') }, { value: 'increase', label: t('increase') }]} />
          <Select label={t('wallet')} value={walletId} onChange={setWalletId} options={ws.map((w) => ({ value: w.id, label: w.name }))} />
          <Field label={`${t('amount')} (${debt.currency})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
          <Field label={t('date')} value={date} onChangeText={setDate} />
          <Button title={t('save')} onPress={save} />
        </Card>
      ) : null}
      <Row gap={space.sm}>
        <Button title={t('edit')} variant="secondary" icon="edit-2" onPress={() => router.push({ pathname: '/debt-form', params: { id } })} />
        <Button
          title={t('delete')}
          variant="ghost"
          onPress={() =>
            confirm(t('delete'), debt.counterparty, async () => {
              try {
                await deleteDebt(requireDb(), id);
                invalidateAll();
                router.back();
              } catch (e) {
                showError(e);
              }
            })
          }
        />
      </Row>
      <SectionTitle>{t('tabTransactions')}</SectionTitle>
      <Card>{(txs.data ?? []).map((tx) => <TxItem key={tx.id} tx={tx} catName={null} />)}</Card>
    </Screen>
  );
}
