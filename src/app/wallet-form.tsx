import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { createWallet, getWallet, updateWallet, WALLET_KINDS } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { useT } from '../i18n';
import { showError, useSettings } from '../state/queries';
import { invalidateAll, requireDb } from '../state/session';
import { Button, Chips, Field, Screen, T, ToggleRow } from '../ui/components';

const SAV_TYPES = ['general', 'emergency', 'car', 'house', 'travel', 'investment', 'custom'] as const;
const COLORS = ['#0F766E', '#1D4ED8', '#7C3AED', '#B45309', '#BE123C', '#15803D', '#475569'];

export default function WalletForm() {
  const t = useT();
  const s = useSettings();
  const { id, kind: kindParam } = useLocalSearchParams<{ id?: string; kind?: (typeof WALLET_KINDS)[number] }>();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<(typeof WALLET_KINDS)[number]>(kindParam ?? 'cash');
  const [target, setTarget] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [priority, setPriority] = useState('0');
  const [description, setDescription] = useState('');
  const [savingsType, setSavingsType] = useState<(typeof SAV_TYPES)[number]>('general');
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
      setTarget(w.target_amount ? toDecimalString(w.target_amount, w.currency) : '');
      setTargetDate(w.target_date ?? '');
      setPriority(String(w.priority ?? 0));
      setDescription(w.description ?? '');
      setSavingsType((w.savings_type as (typeof SAV_TYPES)[number]) ?? 'general');
    });
  }, [id]);

  const save = async () => {
    setBusy(true);
    try {
      const neg = opening.trim().startsWith('-');
      const ob = parseAmount(opening.replace('-', '') || '0', currency) * (neg ? -1 : 1);
      const extra = kind === 'savings'
        ? { targetAmount: target ? parseAmount(target, currency) : null, targetDate: targetDate || null, priority: Math.min(10, Math.max(0, parseInt(priority, 10) || 0)), description: description || null, savingsType }
        : { targetAmount: null, targetDate: null, priority: 0, description: description || null, savingsType: null };
      if (id) await updateWallet(requireDb(), id, { name, kind, openingBalance: ob, color, includeInNetWorth: inNw, ...extra });
      else await createWallet(requireDb(), { name, kind, currency, openingBalance: ob, color, includeInNetWorth: inNw, ...extra });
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
      <Stack.Screen options={{ title: id ? t('editWallet') : kind === 'savings' ? t('newSavingsAccount') : t('newWallet') }} />
      <Field label={t('name')} value={name} onChangeText={setName} />
      <Chips label={t('kind')} value={kind} onChange={setKind} options={WALLET_KINDS.map((k) => ({ value: k, label: t(`kind_${k}`) }))} />
      {id ? (
        <T muted size={13} style={{ marginBottom: 12 }}>{t('currency')}: {currency} — {t('currencyLocked')}</T>
      ) : (
        <Chips label={t('currency')} value={currency} onChange={setCurrency} options={s.currencies.map((c) => ({ value: c, label: c }))} />
      )}
      <Field label={`${t('openingBalance')} (${currency})`} value={opening} onChangeText={setOpening} keyboardType="numbers-and-punctuation" />
      <Chips label="" value={color} onChange={setColor} options={COLORS.map((c) => ({ value: c, label: '●', color: c }))} />
      {kind === 'savings' ? (
        <>
          <Chips label={t('savingsType')} value={savingsType} onChange={setSavingsType} options={SAV_TYPES.map((x) => ({ value: x, label: t(`sv_${x}`) }))} />
          <Field label={`${t('target')} (${currency})`} value={target} onChangeText={setTarget} keyboardType="decimal-pad" />
          <Field label={`${t('targetDate')} (${t('optional')})`} value={targetDate} onChangeText={setTargetDate} placeholder="YYYY-MM-DD" />
          <Field label={`${t('priority')} (0–10)`} value={priority} onChangeText={setPriority} keyboardType="number-pad" />
        </>
      ) : null}
      <Field label={`${t('description')} (${t('optional')})`} value={description} onChangeText={setDescription} />
      <ToggleRow label={t('includeInNetWorth')} value={inNw} onChange={setInNw} />
      <Button title={t('save')} onPress={save} loading={busy} icon="check" />
    </Screen>
  );
}
