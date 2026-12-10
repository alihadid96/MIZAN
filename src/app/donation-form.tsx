import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { DONATION_TYPES, listAllocationCategories, listIncomeSources, recordDonation, type DonationType } from '../core/engine';
import { parseAmount } from '../core/money';
import { today } from '../core/util';
import { useLang, useT } from '../i18n';
import { showError, useWallets } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Banner, Button, Chips, Field, Screen, Select } from '../ui/components';

export default function DonationForm() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const wallets = useWallets();
  const sources = useDbQuery(['sources'], (db) => listIncomeSources(db));
  const reserves = useDbQuery(['alloc-cats'], (db) => listAllocationCategories(db));
  const [walletId, setWalletId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [recipient, setRecipient] = useState('');
  const [type, setType] = useState<DonationType>('charity');
  const [description, setDescription] = useState('');
  const [method, setMethod] = useState('');
  const [sourceId, setSourceId] = useState('__none__');
  const [reserveId, setReserveId] = useState('__none__');
  const [date, setDate] = useState(today());

  useEffect(() => {
    if (!walletId && wallets.data?.length) setWalletId(wallets.data.find((w) => w.kind !== 'savings')?.id ?? wallets.data[0].id);
    const don = reserves.data?.find((r) => r.kind === 'reserve' && r.name.startsWith('Donations'));
    if (don && reserveId === '__none__') setReserveId(don.id);
  }, [wallets.data, reserves.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const w = wallets.data?.find((x) => x.id === walletId);
  const save = async () => {
    try {
      if (!w) throw new Error('wallet_not_found');
      await recordDonation(requireDb(), {
        walletId: w.id, amount: parseAmount(amount, w.currency), date, recipient, donationType: type, description, paymentMethod: method || null,
        incomeSourceId: sourceId === '__none__' ? null : sourceId, reserveCategoryId: reserveId === '__none__' ? null : reserveId,
      });
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };
  return (
    <Screen>
      <Banner tone="info" text={t('donationsAreExpenses')} />
      <Field label={`${t('amount')}${w ? ` (${w.currency})` : ''}`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" style={{ fontSize: 24, fontWeight: '700' }} />
      <Select label={t('wallet')} value={walletId} onChange={setWalletId} options={(wallets.data ?? []).map((x) => ({ value: x.id, label: `${x.name} · ${x.currency}` }))} />
      <Field label={t('recipient')} value={recipient} onChangeText={setRecipient} />
      <Chips label={t('donationType')} value={type} onChange={setType} options={DONATION_TYPES.map((x) => ({ value: x, label: t(`dt_${x}`) }))} />
      <Field label={t('description')} value={description} onChangeText={setDescription} />
      <Field label={`${t('paymentMethod')} (${t('optional')})`} value={method} onChangeText={setMethod} />
      <Select label={`${t('payFromReserve')} (${t('optional')})`} value={reserveId} onChange={setReserveId}
        options={[{ value: '__none__', label: t('none') }, ...(reserves.data ?? []).filter((r) => r.kind === 'reserve').map((r) => ({ value: r.id, label: lang === 'ar' ? r.name_ar ?? r.name : r.name }))]} />
      <Select label={`${t('source')} (${t('optional')})`} value={sourceId} onChange={setSourceId} options={[{ value: '__none__', label: t('none') }, ...(sources.data ?? []).map((x) => ({ value: x.id, label: x.name }))]} />
      <Field label={t('date')} value={date} onChangeText={setDate} />
      <Button title={t('save')} onPress={save} icon="check" />
    </Screen>
  );
}
