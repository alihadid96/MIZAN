import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { createRule, deleteRule, getRule, listIncomeSources, updateRule, type RecurringRule } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { today } from '../core/util';
import { useLang, useT } from '../i18n';
import { catLabel, confirm, showError, useCategories, useWallets } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Button, Chips, Field, Screen, Select, ToggleRow } from '../ui/components';
import { space, useColors } from '../ui/theme';

export default function RuleForm() {
  const t = useT();
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const { id } = useLocalSearchParams<{ id?: string }>();
  const wallets = useWallets();
  const [type, setType] = useState<RecurringRule['type']>('expense');
  const cats = useCategories(type === 'transfer' ? undefined : type);
  const [walletId, setWalletId] = useState<string | null>(null);
  const [toWalletId, setToWalletId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [toAmount, setToAmount] = useState('');
  const [categoryId, setCategoryId] = useState<string>('__none__');
  const [frequency, setFrequency] = useState<RecurringRule['frequency']>('monthly');
  const [interval, setInterval] = useState('1');
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState('');
  const [note, setNote] = useState('');
  const [active, setActive] = useState(true);
  const [autoPost, setAutoPost] = useState(false);
  const [sourceId, setSourceId] = useState('__none__');
  const sources = useDbQuery(['sources'], (db) => listIncomeSources(db));

  useEffect(() => {
    if (!id) return;
    getRule(requireDb(), id).then(async (r) => {
      if (!r) return;
      const db = requireDb();
      const wc = (await db.first<{ currency: string }>('SELECT currency FROM wallets WHERE id=?', [r.wallet_id]))?.currency ?? 'USD';
      const tc = r.to_wallet_id ? (await db.first<{ currency: string }>('SELECT currency FROM wallets WHERE id=?', [r.to_wallet_id]))?.currency : null;
      setType(r.type);
      setWalletId(r.wallet_id);
      setToWalletId(r.to_wallet_id);
      setAmount(toDecimalString(r.amount, wc));
      if (r.to_amount && tc) setToAmount(toDecimalString(r.to_amount, tc));
      setCategoryId(r.category_id ?? '__none__');
      setFrequency(r.frequency);
      setInterval(String(r.interval));
      setStart(r.start_date);
      setEnd(r.end_date ?? '');
      setNote(r.note ?? '');
      setActive(!!r.active);
      setAutoPost(!!r.auto_post);
      setSourceId(r.income_source_id ?? '__none__');
    });
  }, [id]);

  const from = wallets.data?.find((w) => w.id === walletId);
  const to = wallets.data?.find((w) => w.id === toWalletId);
  const cross = type === 'transfer' && from && to && from.currency !== to.currency;

  const save = async () => {
    try {
      if (!from) throw new Error('wallet_not_found');
      const input = {
        type, walletId: from.id, toWalletId: type === 'transfer' ? toWalletId : null, amount: parseAmount(amount, from.currency),
        toAmount: cross && to ? parseAmount(toAmount, to.currency) : null, categoryId: categoryId === '__none__' ? null : categoryId,
        note, frequency, interval: Math.max(1, parseInt(interval, 10) || 1), startDate: start, endDate: end || null,
        autoPost, incomeSourceId: type === 'income' && sourceId !== '__none__' ? sourceId : null,
      };
      if (id) await updateRule(requireDb(), id, { ...input, active });
      else await createRule(requireDb(), input);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  const wOpts = (wallets.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.currency}` }));
  return (
    <Screen>
      <Chips value={type} onChange={setType} options={[
        { value: 'expense', label: t('type_expense'), color: c.expense },
        { value: 'income', label: t('type_income'), color: c.income },
        { value: 'transfer', label: t('type_transfer'), color: c.transfer },
      ]} />
      <Field label={t('note')} value={note} onChangeText={setNote} placeholder={lang === 'ar' ? 'مثال: إيجار' : 'e.g. Rent'} />
      <Select label={type === 'transfer' ? t('fromWallet') : t('wallet')} value={walletId} onChange={setWalletId} options={wOpts} />
      <Field label={`${t('amount')}${from ? ` (${from.currency})` : ''}`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      {type === 'transfer' ? (
        <>
          <Select label={t('toWallet')} value={toWalletId} onChange={setToWalletId} options={wOpts.filter((o) => o.value !== walletId)} />
          {cross && to ? <Field label={t('receivedAmount', { c: to.currency })} value={toAmount} onChangeText={setToAmount} keyboardType="decimal-pad" /> : null}
        </>
      ) : (
        <Select label={t('category')} value={categoryId} onChange={setCategoryId} options={[{ value: '__none__', label: t('uncategorized') }, ...(cats.data ?? []).map((x) => ({ value: x.id, label: catLabel(x, lang) }))]} />
      )}
      <Chips label={t('frequency')} value={frequency} onChange={setFrequency} options={(['daily', 'weekly', 'monthly', 'yearly'] as const).map((f) => ({ value: f, label: t(`freq_${f}`) }))} />
      <Field label={t('every')} value={interval} onChangeText={setInterval} keyboardType="number-pad" />
      <Field label={t('startDate')} value={start} onChangeText={setStart} />
      <Field label={`${t('endDate')} (${t('optional')})`} value={end} onChangeText={setEnd} placeholder="YYYY-MM-DD" />
      {type === 'income' ? (
        <Select label={`${t('source')} (${t('optional')})`} value={sourceId} onChange={setSourceId} options={[{ value: '__none__', label: t('none_source') }, ...(sources.data ?? []).map((x) => ({ value: x.id, label: x.name }))]} />
      ) : null}
      <ToggleRow label={t('autoPost')} value={autoPost} onChange={setAutoPost} hint={t('autoPostHint')} />
      {id ? <ToggleRow label={t('active')} value={active} onChange={setActive} /> : null}
      <Button title={t('save')} onPress={save} icon="check" />
      {id ? <Button title={t('delete')} variant="ghost" style={{ marginTop: space.sm }} onPress={() => confirm(t('delete'), note, async () => { await deleteRule(requireDb(), id); invalidateAll(); router.back(); })} /> : null}
    </Screen>
  );
}
