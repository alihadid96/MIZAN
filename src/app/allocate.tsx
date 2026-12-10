import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, View } from 'react-native';
import {
  allocate, applyAllocations, availableIn, getTransaction, incomeAllocationStatus, listAllocationCategories, listTemplates, listTransactions,
  saveTemplate, suggestAllocation, templateForIncome,
} from '../core/engine';
import { formatMoney, MoneyError, parseAmount, toDecimalString } from '../core/money';
import { today } from '../core/util';
import { useLang, useT } from '../i18n';
import { showError, useSettings, useWallets } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Banner, Button, Card, Chips, Field, Money, Row, Screen, Select, T } from '../ui/components';
import { space, useColors } from '../ui/theme';

/**
 * Distribute received money. With ?incomeTxId: distribute that payment (validated against its unallocated part).
 * Without: allocate from the general available balance.
 */
export default function Allocate() {
  const t = useT();
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const params = useLocalSearchParams<{ incomeTxId?: string }>();
  const [incomeTxId, setIncomeTxId] = useState<string | null>(params.incomeTxId ?? null);
  const cats = useDbQuery(['alloc-cats'], (db) => listAllocationCategories(db));
  const templates = useDbQuery(['templates'], listTemplates);
  const recentIncome = useDbQuery(['tx', 'income-recent'], (db) => listTransactions(db, { types: ['income'], limit: 30 }));
  const status = useDbQuery(['alloc-status', incomeTxId], (db) => (incomeTxId ? incomeAllocationStatus(db, incomeTxId) : Promise.resolve(null)));
  const wallets = useWallets();
  const [currency, setCurrency] = useState(s.baseCurrency);
  const avail = useDbQuery(['available', currency], (db) => availableIn(db, currency));
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [received, setReceived] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [tplName, setTplName] = useState('');

  const cur = status.data?.currency ?? currency;
  const pool = status.data ? status.data.unallocated : avail.data ?? 0;

  // Pre-fill from the best template for this income.
  useEffect(() => {
    if (!incomeTxId || !status.data) return;
    (async () => {
      const db = requireDb();
      const tx = await getTransaction(db, incomeTxId);
      const tpl = await templateForIncome(db, tx?.income_source_id ?? null);
      if (tpl) applyTpl(tpl.items);
    })();
  }, [incomeTxId, status.data?.unallocated]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyTpl = (items: { category_id: string; mode: 'percent' | 'fixed'; value: number; currency: string | null }[]) => {
    const sug = suggestAllocation(items, pool, cur);
    const next: Record<string, string> = {};
    for (const i of sug.items) if (i.amount > 0) next[i.categoryId] = toDecimalString(i.amount, cur);
    setAmounts(next);
  };

  const parsed = useMemo(() => {
    let total = 0;
    let error: string | null = null;
    const items: { categoryId: string; amount: number; receivedAmount?: number | null }[] = [];
    for (const [k, v] of Object.entries(amounts)) {
      if (!v.trim()) continue;
      try {
        const a = parseAmount(v, cur);
        if (a > 0) {
          const cat = cats.data?.find((x) => x.id === k);
          const sw = wallets.data?.find((w) => w.id === cat?.wallet_id);
          const r = sw && sw.currency !== cur && received[k] ? parseAmount(received[k], sw.currency) : null;
          items.push({ categoryId: k, amount: a, receivedAmount: r });
          total += a;
        }
      } catch (e) {
        error = (e as MoneyError).message;
      }
    }
    return { items, total, error };
  }, [amounts, received, cur, cats.data, wallets.data]);
  const over = parsed.total > pool;

  const apply = async () => {
    setBusy(true);
    try {
      const db = requireDb();
      if (incomeTxId) await applyAllocations(db, incomeTxId, parsed.items, today());
      else {
        await db.transaction(async () => {
          for (const i of parsed.items) await allocate(db, { categoryId: i.categoryId, amount: i.amount, currency: cur, receivedAmount: i.receivedAmount, walletId: defaultWallet(), date: today() });
        });
      }
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };
  const defaultWallet = () => wallets.data?.filter((w) => w.kind !== 'savings' && w.currency === cur).sort((a, b) => b.balance - a.balance)[0]?.id ?? null;

  const saveTpl = async () => {
    try {
      if (!tplName.trim() || !parsed.items.length || pool <= 0) return;
      // Saved as percentages of this amount so it scales with future payments.
      await saveTemplate(requireDb(), {
        name: tplName, sourceKind: 'any',
        items: parsed.items.map((i) => ({ categoryId: i.categoryId, mode: 'percent' as const, value: Math.max(1, Math.round((i.amount / pool) * 10000)) })),
      });
      setTplName('');
      invalidateAll();
      Alert.alert(t('templates'), t('done'));
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: incomeTxId ? t('allocateIncome') : t('allocate') }} />
      <Banner tone="info" text={t('allocationNotExpense')} />
      <Select
        label={t('source')}
        value={incomeTxId ?? '__avail__'}
        onChange={(v) => { setIncomeTxId(v === '__avail__' ? null : v); setAmounts({}); }}
        options={[
          { value: '__avail__', label: t('fromAvailable') },
          ...(recentIncome.data ?? []).map((x) => ({ value: x.id, label: `${x.date} · ${x.source_name ?? x.note ?? t('type_income')}`, subtitle: formatMoney(x.amount, x.currency, lang) })),
        ]}
      />
      {!incomeTxId ? <Chips label={t('currency')} value={currency} onChange={setCurrency} options={s.currencies.map((x) => ({ value: x, label: x }))} /> : null}
      <Card>
        {status.data ? (
          <Row style={{ justifyContent: 'space-between' }}>
            <View><T size={11} muted>{t('totalReceived')}</T><Money minor={status.data.amount} currency={cur} size={13} /></View>
            <View><T size={11} muted>{t('totalAllocated')}</T><Money minor={status.data.allocated + parsed.total} currency={cur} size={13} /></View>
            <View><T size={11} muted>{t('unallocated')}</T><Money minor={status.data.unallocated - parsed.total} currency={cur} size={13} color={over ? c.expense : c.income} /></View>
          </Row>
        ) : (
          <Row style={{ justifyContent: 'space-between' }}>
            <View><T size={11} muted>{t('available')}</T><Money minor={pool} currency={cur} size={13} /></View>
            <View><T size={11} muted>{t('totalAllocated')}</T><Money minor={parsed.total} currency={cur} size={13} /></View>
            <View><T size={11} muted>{t('remaining')}</T><Money minor={pool - parsed.total} currency={cur} size={13} color={over ? c.expense : c.income} /></View>
          </Row>
        )}
        {over ? <T color={c.expense} size={12}>{t('overAllocated')}</T> : null}
      </Card>

      {templates.data?.length ? (
        <Chips label={t('applyTemplate')} value={null} onChange={(id) => { const tp = templates.data!.find((x) => x.id === id); if (tp) applyTpl(tp.items); }}
          options={templates.data.map((x) => ({ value: x.id, label: x.name }))} />
      ) : null}

      <Card>
        {(cats.data ?? []).map((cat) => {
          const sw = wallets.data?.find((w) => w.id === cat.wallet_id);
          const needsWallet = cat.kind === 'savings' && !cat.wallet_id;
          return (
            <View key={cat.id} style={{ marginBottom: space.sm }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T size={13} weight="600" color={cat.color ?? undefined} style={{ flex: 1 }}>● {lang === 'ar' ? cat.name_ar ?? cat.name : cat.name}</T>
                <T size={11} muted>{cat.kind === 'savings' ? (sw ? `→ ${sw.name}` : t('allocation_needs_wallet')) : t('reserved')}</T>
              </Row>
              {needsWallet ? (
                <Button title={t('savingsWallet')} variant="ghost" onPress={() => router.push({ pathname: '/allocation-category-form', params: { id: cat.id } })} />
              ) : (
                <Field placeholder={`0 ${cur}`} value={amounts[cat.id] ?? ''} keyboardType="decimal-pad" onChangeText={(v) => setAmounts({ ...amounts, [cat.id]: v })} style={{ paddingVertical: 8 }} />
              )}
              {sw && sw.currency !== cur && amounts[cat.id] ? (
                <Field label={t('receivedAmount', { c: sw.currency })} value={received[cat.id] ?? ''} keyboardType="decimal-pad" onChangeText={(v) => setReceived({ ...received, [cat.id]: v })} />
              ) : null}
            </View>
          );
        })}
      </Card>
      {parsed.error ? <T color={c.expense}>{t(parsed.error)}</T> : null}
      <Button title={t('apply')} icon="check" disabled={!parsed.items.length || over || !!parsed.error} loading={busy} onPress={apply} />
      <Row style={{ marginTop: space.md }}>
        <View style={{ flex: 1 }}><Field placeholder={t('saveAsTemplate')} value={tplName} onChangeText={setTplName} /></View>
        <Button title={t('save')} variant="secondary" onPress={saveTpl} disabled={!tplName.trim() || !parsed.items.length} style={{ marginBottom: space.md }} />
      </Row>
      <Button title={t('skip')} variant="ghost" onPress={() => router.back()} />
    </Screen>
  );
}
