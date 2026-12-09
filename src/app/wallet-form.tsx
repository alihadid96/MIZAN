import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { createWallet, getWallet, updateWallet, WALLET_KINDS } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { useT } from '../i18n';
import { showError, useSettings } from '../state/queries';
import { invalidateAll, requireDb } from '../state/session';
import { Button, Chips, Field, Screen, T, ToggleRow } from '../ui/components';

const COLORS = ['#0F766E', '#1D4ED8', '#7C3AED', '#B45309', '#BE123C', '#15803D', '#475569'];

export default function WalletForm() {
  const t = useT();
  const s = useSettings();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<(typeof WALLET_KINDS)[number]>('cash');
  const [currency, setCurrency] = useState(s.baseCurrency);
  const [opening, setOpening] = useState('0');
  const [color, setColor] = useState(COLORS[0]);
  const [inNw, setInNw] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    getWallet(requireDb(), id).then((w) => {
      if (!w) return;
      setName(w.name);
      setKind(w.kind);
      setCurrency(w.currency);
      setOpening(toDecimalString(w.opening_balance, w.currency));
      setColor(w.color ?? COLORS[0]);
      setInNw(!!w.include_in_net_worth);
    });
  }, [id]);

  const save = async () => {
    setBusy(true);
    try {
      const neg = opening.trim().startsWith('-');
      const ob = parseAmount(opening.replace('-', '') || '0', currency) * (neg ? -1 : 1);
      if (id) await updateWallet(requireDb(), id, { name, kind, openingBalance: ob, color, includeInNetWorth: inNw });
      else await createWallet(requireDb(), { name, kind, currency, openingBalance: ob, color, includeInNetWorth: inNw });
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: id ? t('editWallet') : t('newWallet') }} />
      <Field label={t('name')} value={name} onChangeText={setName} />
      <Chips label={t('kind')} value={kind} onChange={setKind} options={WALLET_KINDS.map((k) => ({ value: k, label: t(`kind_${k}`) }))} />
      {id ? (
        <T muted size={13} style={{ marginBottom: 12 }}>{t('currency')}: {currency} — {t('currencyLocked')}</T>
      ) : (
        <Chips label={t('currency')} value={currency} onChange={setCurrency} options={s.currencies.map((c) => ({ value: c, label: c }))} />
      )}
      <Field label={`${t('openingBalance')} (${currency})`} value={opening} onChangeText={setOpening} keyboardType="numbers-and-punctuation" />
      <Chips label="" value={color} onChange={setColor} options={COLORS.map((c) => ({ value: c, label: '●', color: c }))} />
      <ToggleRow label={t('includeInNetWorth')} value={inNw} onChange={setInNw} />
      <Button title={t('save')} onPress={save} loading={busy} icon="check" />
    </Screen>
  );
}
