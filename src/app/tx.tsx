import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { createTransaction, deleteTransaction, getTransaction, updateTransaction, type TxInput } from '../core/engine';
import { impliedRate, parseAmount, toDecimalString } from '../core/money';
import { addDays, today } from '../core/util';
import { useLang, useT } from '../i18n';
import { catLabel, confirm, showError, useCategories, useWallets } from '../state/queries';
import { invalidateAll, requireDb } from '../state/session';
import { Banner, Button, Chips, Field, Row, Screen, Select, T } from '../ui/components';
import { space, useColors } from '../ui/theme';

type Kind = 'expense' | 'income' | 'transfer';

export default function TxForm() {
  const t = useT();
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const params = useLocalSearchParams<{ id?: string; type?: Kind }>();
  const editing = !!params.id;
  const wallets = useWallets();
  const [type, setType] = useState<Kind>(params.type ?? 'expense');
  const cats = useCategories(type === 'transfer' ? undefined : type);
  const [walletId, setWalletId] = useState<string | null>(null);
  const [toWalletId, setToWalletId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [toAmount, setToAmount] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!params.id) return;
    getTransaction(requireDb(), params.id).then((tx) => {
      if (!tx) return;
      setType(tx.type as Kind);
      setWalletId(tx.wallet_id);
      setToWalletId(tx.to_wallet_id);
      setAmount(toDecimalString(tx.amount, tx.currency));
      if (tx.to_amount != null && tx.to_currency) setToAmount(toDecimalString(tx.to_amount, tx.to_currency));
      setCategoryId(tx.category_id);
      setDate(tx.date);
      setNote(tx.note ?? '');
    });
  }, [params.id]);

  useEffect(() => {
    if (!walletId && wallets.data?.length) setWalletId(wallets.data[0].id);
  }, [wallets.data, walletId]);

  const from = wallets.data?.find((w) => w.id === walletId);
  const to = wallets.data?.find((w) => w.id === toWalletId);
  const cross = type === 'transfer' && from && to && from.currency !== to.currency;

  const rateText = useMemo(() => {
    if (!cross || !from || !to) return null;
    try {
      const a = parseAmount(amount, from.currency);
      const b = parseAmount(toAmount, to.currency);
      return t('rateShown', { a: from.currency, r: impliedRate(a, from.currency, b, to.currency), b: to.currency });
    } catch {
      return null;
    }
  }, [cross, from, to, amount, toAmount, t]);

  const save = async () => {
    setErr(null);
    if (!from) return setErr(t('noWallets'));
    let input: TxInput;
    try {
      const a = parseAmount(amount, from.currency);
      if (type === 'transfer') {
        if (!to) return setErr(t('transfer_same_wallet'));
        input = { type, walletId: from.id, toWalletId: to.id, amount: a, toAmount: cross ? parseAmount(toAmount, to.currency) : null, date, note };
      } else {
        input = { type, walletId: from.id, amount: a, categoryId, date, note };
      }
    } catch (e) {
      return setErr(t((e as Error).message));
    }
    setBusy(true);
    try {
      if (editing) await updateTransaction(requireDb(), params.id!, input);
      else await createTransaction(requireDb(), input);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  const walletOptions = (wallets.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.currency}` }));
  const catOptions = [{ value: '__none__', label: t('uncategorized') }, ...(cats.data ?? []).map((x) => ({ value: x.id, label: catLabel(x, lang) }))];

  return (
    <Screen>
      <Stack.Screen options={{ title: editing ? t('editTransaction') : t('newTransaction') }} />
      {!wallets.data?.length ? (
        <>
          <Banner text={t('noWallets')} />
          <Button title={t('newWallet')} onPress={() => router.replace('/wallet-form')} />
        </>
      ) : (
        <View>
          <Chips
            value={type}
            onChange={(v) => { setType(v); setCategoryId(null); }}
            options={[
              { value: 'expense', label: t('type_expense'), color: c.expense },
              { value: 'income', label: t('type_income'), color: c.income },
              { value: 'transfer', label: t('type_transfer'), color: c.transfer },
            ]}
          />
          <Field
            label={`${t('amount')}${from ? ` (${from.currency})` : ''}`}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="0"
            style={{ fontSize: 26, fontWeight: '700', writingDirection: 'ltr' }}
            autoFocus={!editing}
          />
          <Select label={type === 'transfer' ? t('fromWallet') : t('wallet')} value={walletId} options={walletOptions} onChange={setWalletId} />
          {type === 'transfer' ? (
            <>
              <Select label={t('toWallet')} value={toWalletId} options={walletOptions.filter((o) => o.value !== walletId)} onChange={setToWalletId} />
              {cross && to ? (
                <Field label={t('receivedAmount', { c: to.currency })} value={toAmount} onChangeText={setToAmount} keyboardType="decimal-pad" hint={rateText ?? undefined} />
              ) : null}
            </>
          ) : (
            <Select label={t('category')} value={categoryId ?? '__none__'} options={catOptions} onChange={(v) => setCategoryId(v === '__none__' ? null : v)} />
          )}
          <Field label={t('date')} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" autoCapitalize="none" />
          <Row style={{ marginTop: -space.sm, marginBottom: space.md }}>
            <Button title={t('date') + ': ' + today()} variant="ghost" onPress={() => setDate(today())} />
            <Button title={addDays(today(), -1)} variant="ghost" onPress={() => setDate(addDays(today(), -1))} />
          </Row>
          <Field label={`${t('note')} (${t('optional')})`} value={note} onChangeText={setNote} multiline />
          {err ? <T color={c.danger} style={{ marginBottom: space.sm }}>{err}</T> : null}
          <Button title={t('save')} onPress={save} loading={busy} icon="check" />
          {editing ? (
            <Button
              title={t('delete')}
              variant="ghost"
              style={{ marginTop: space.sm }}
              onPress={() =>
                confirm(t('delete'), t('deleteTxConfirm'), async () => {
                  try {
                    await deleteTransaction(requireDb(), params.id!);
                    invalidateAll();
                    router.back();
                  } catch (e) {
                    showError(e);
                  }
                })
              }
            />
          ) : null}
        </View>
      )}
    </Screen>
  );
}
