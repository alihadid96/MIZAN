import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { listCommitments, payCommitment, setCommitmentCancelled, type CommitmentWithPaid } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { today } from '../core/util';
import { useT } from '../i18n';
import { showError, useWallets } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Banner, Button, Card, Chips, Empty, Fab, Field, Money, Progress, Row, Screen, Select, T } from '../ui/components';
import { space, useColors } from '../ui/theme';

function PayBox({ c, onDone }: { c: CommitmentWithPaid; onDone: () => void }) {
  const t = useT();
  const wallets = useWallets();
  const ws = (wallets.data ?? []).filter((w) => w.currency === c.currency);
  const [walletId, setWalletId] = useState<string | null>(ws[0]?.id ?? null);
  const [amount, setAmount] = useState(toDecimalString(c.remaining, c.currency));
  const [date, setDate] = useState(today());
  return (
    <View style={{ marginTop: space.sm }}>
      <Select label={t('wallet')} value={walletId} onChange={setWalletId} options={ws.map((w) => ({ value: w.id, label: w.name }))} />
      <Row>
        <View style={{ flex: 1 }}><Field label={t('amount')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" /></View>
        <View style={{ flex: 1 }}><Field label={t('date')} value={date} onChangeText={setDate} /></View>
      </Row>
      <Button title={t('pay')} onPress={async () => {
        try {
          if (!walletId) throw new Error('wallet_not_found');
          await payCommitment(requireDb(), c.id, walletId, parseAmount(amount, c.currency), date);
          invalidateAll();
          onDone();
        } catch (e) { showError(e); }
      }} />
    </View>
  );
}

export default function Commitments() {
  const t = useT();
  const col = useColors();
  const [status, setStatus] = useState<'open' | 'paid' | 'cancelled' | 'all'>('open');
  const [paying, setPaying] = useState<string | null>(null);
  const q = useDbQuery(['commit', status], (db) => listCommitments(db, { status }, today()));
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Banner tone="info" text={t('commitmentsHint')} />
        <Chips value={status} onChange={setStatus} options={(['open', 'paid', 'cancelled', 'all'] as const).map((x) => ({ value: x, label: x === 'all' ? t('all') : t(`st_${x}`) }))} />
        {q.data?.length ? q.data.map((c) => (
          <Card key={c.id} onPress={() => router.push({ pathname: '/commitment-form', params: { id: c.id } })}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T weight="700">{c.name}</T>
                <T size={11} color={c.overdue ? col.expense : col.muted}>{t('dueDate2')}: {c.due_date}{c.overdue ? ` · ${t('overdue')}` : ''}{c.payee ? ` · ${c.payee}` : ''}</T>
              </View>
              <Money minor={c.amount} currency={c.currency} weight="700" />
            </Row>
            {c.paid > 0 ? <><Progress ratio={c.paid / c.amount} color={col.income} /><T size={11} muted>{t('paid')}: {toDecimalString(c.paid, c.currency)} · {t('remainingToPay')}: {toDecimalString(c.remaining, c.currency)}</T></> : null}
            {c.status === 'open' ? (
              <Row gap={space.sm} style={{ marginTop: 6 }}>
                <Button title={t('pay')} icon="check" variant="secondary" onPress={() => setPaying(paying === c.id ? null : c.id)} />
                <Button title={t('cancelCommitment')} variant="ghost" onPress={async () => { await setCommitmentCancelled(requireDb(), c.id, true); invalidateAll(); }} />
              </Row>
            ) : c.status === 'cancelled' ? (
              <Button title={t('reopen')} variant="ghost" onPress={async () => { await setCommitmentCancelled(requireDb(), c.id, false); invalidateAll(); }} />
            ) : null}
            {paying === c.id ? <PayBox c={c} onDone={() => setPaying(null)} /> : null}
          </Card>
        )) : <Empty text={t('newCommitment')} icon="file-text" />}
      </Screen>
      <Fab onPress={() => router.push('/commitment-form')} />
    </View>
  );
}
