import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { deleteWallet, getWallet, listTransactions, reconcileWallet, updateWallet, walletBalance } from '../../core/engine';
import { parseAmount } from '../../core/money';
import { today } from '../../core/util';
import { useLang, useT } from '../../i18n';
import { catLabel, confirm, showError } from '../../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../../state/session';
import { Button, Card, Empty, Field, Money, Row, Screen, SectionTitle, T } from '../../ui/components';
import { TxItem } from '../../ui/TxItem';
import { space } from '../../ui/theme';

export default function WalletDetail() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const { id } = useLocalSearchParams<{ id: string }>();
  const w = useDbQuery(['wallet', id], async (db) => {
    const x = await getWallet(db, id);
    return x ? { ...x, balance: await walletBalance(db, id) } : null;
  });
  const txs = useDbQuery(['tx', 'wallet', id], (db) => listTransactions(db, { walletId: id, limit: 300 }));
  const [actual, setActual] = useState('');
  const [showRec, setShowRec] = useState(false);

  if (!w.data) return <Screen><Empty text="…" /></Screen>;
  const wallet = w.data;

  const reconcile = async () => {
    try {
      const neg = actual.trim().startsWith('-');
      const v = parseAmount(actual.replace('-', ''), wallet.currency) * (neg ? -1 : 1);
      await reconcileWallet(requireDb(), id, v, today(), t('reconcile'));
      invalidateAll();
      setShowRec(false);
      setActual('');
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: wallet.name }} />
      <Card>
        <T muted>{t(`kind_${wallet.kind}`)} · {wallet.currency}</T>
        <Money minor={wallet.balance} currency={wallet.currency} size={28} weight="800" />
      </Card>
      <Row gap={space.sm} style={{ flexWrap: 'wrap', marginBottom: space.md }}>
        <Button title={t('edit')} icon="edit-2" variant="secondary" onPress={() => router.push({ pathname: '/wallet-form', params: { id } })} />
        <Button title={t('reconcile')} icon="sliders" variant="secondary" onPress={() => setShowRec(!showRec)} />
        <Button
          title={wallet.archived ? t('unarchive') : t('archive')}
          icon="archive"
          variant="secondary"
          onPress={async () => {
            await updateWallet(requireDb(), id, { archived: !wallet.archived });
            invalidateAll();
          }}
        />
        <Button
          title={t('delete')}
          icon="trash-2"
          variant="ghost"
          onPress={() =>
            confirm(t('delete'), t('deleteWalletConfirm'), async () => {
              try {
                await deleteWallet(requireDb(), id);
                invalidateAll();
                router.back();
              } catch (e) {
                showError(e);
              }
            })
          }
        />
      </Row>
      {showRec ? (
        <Card>
          <T muted size={13} style={{ marginBottom: space.sm }}>{t('reconcileHint')}</T>
          <Field label={`${t('actualBalance')} (${wallet.currency})`} value={actual} onChangeText={setActual} keyboardType="numbers-and-punctuation" />
          <Button title={t('save')} onPress={reconcile} />
        </Card>
      ) : null}
      <SectionTitle>{t('tabTransactions')}</SectionTitle>
      <Card>
        {txs.data?.length ? txs.data.map((tx) => <TxItem key={tx.id} tx={tx} catName={tx.category_name ? catLabel({ name: tx.category_name, name_ar: tx.category_name_ar }, lang) : null} />) : <Empty text={t('noTransactions')} />}
      </Card>
    </Screen>
  );
}
