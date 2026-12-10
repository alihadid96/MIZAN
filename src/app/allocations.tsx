import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { deleteAllocation, financialPosition, listAllocationCategories, listAllocations, releaseReserve, reserveBalances } from '../core/engine';
import { formatMoney, parseAmount } from '../core/money';
import { today } from '../core/util';
import { useLang, useT } from '../i18n';
import { confirm, showError, useSettings, useWallets } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Banner, Button, Card, Field, ListItem, Money, Row, Screen, SectionTitle, T } from '../ui/components';
import { space, useColors } from '../ui/theme';

/** Allocation hub: available vs reserved, reserves per purpose (with release), purposes setup and history. */
export default function Allocations() {
  const t = useT();
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const d = today();
  const pos = useDbQuery(['pos', s.baseCurrency, d], (db) => financialPosition(db, s.baseCurrency, d));
  const reserves = useDbQuery(['reserves'], (db) => reserveBalances(db));
  const cats = useDbQuery(['alloc-cats', 'all'], (db) => listAllocationCategories(db, true));
  const hist = useDbQuery(['alloc-hist'], (db) => listAllocations(db, { limit: 100 }));
  const wallets = useWallets(true);
  const [releasing, setReleasing] = useState<{ id: string; currency: string } | null>(null);
  const [amount, setAmount] = useState('');
  const name = (id: string) => {
    const x = cats.data?.find((k) => k.id === id);
    return x ? (lang === 'ar' ? x.name_ar ?? x.name : x.name) : '';
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Banner tone="info" text={t('allocationNotExpense')} />
        {pos.data ? (
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <View><T size={11} muted>{t('cashBank')}</T><Money minor={pos.data.cashBank} currency={s.baseCurrency} size={13} /></View>
              <View><T size={11} muted>{t('reserved')}</T><Money minor={pos.data.reserved} currency={s.baseCurrency} size={13} /></View>
              <View><T size={11} muted>{t('available')}</T><Money minor={pos.data.available} currency={s.baseCurrency} size={13} weight="700" color={pos.data.available < 0 ? c.expense : c.income} /></View>
            </Row>
          </Card>
        ) : null}
        <Button title={t('allocate')} icon="pie-chart" onPress={() => router.push('/allocate')} style={{ marginBottom: space.md }} />

        <SectionTitle>{t('reserved')}</SectionTitle>
        <Card>
          {(reserves.data ?? []).filter((r) => r.reserved > 0).map((r) => (
            <View key={r.category_id + r.currency}>
              <ListItem
                icon="lock"
                title={name(r.category_id)}
                subtitle={`${t('totalAllocated')}: ${formatMoney(r.allocatedTotal, r.currency, lang)} · ${t('paid')}: ${formatMoney(r.used, r.currency, lang)}`}
                right={<Money minor={r.reserved} currency={r.currency} size={13} />}
                onPress={() => { setReleasing({ id: r.category_id, currency: r.currency }); setAmount(''); }}
              />
              {releasing?.id === r.category_id && releasing.currency === r.currency ? (
                <Row>
                  <View style={{ flex: 1 }}><Field placeholder={t('releaseHint')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" /></View>
                  <Button title={t('release')} variant="secondary" style={{ marginBottom: space.md }} onPress={async () => {
                    try { await releaseReserve(requireDb(), r.category_id, r.currency, parseAmount(amount, r.currency), d); setReleasing(null); invalidateAll(); } catch (e) { showError(e); }
                  }} />
                </Row>
              ) : null}
            </View>
          ))}
          {!(reserves.data ?? []).some((r) => r.reserved > 0) ? <T muted>—</T> : null}
        </Card>

        <SectionTitle action={t('add')} onAction={() => router.push('/allocation-category-form')}>{t('allocationCategories')}</SectionTitle>
        <Card>
          {(cats.data ?? []).map((x) => (
            <ListItem
              key={x.id}
              icon={x.kind === 'savings' ? 'archive' : 'lock'}
              color={x.color ?? undefined}
              title={lang === 'ar' ? x.name_ar ?? x.name : x.name}
              subtitle={x.kind === 'savings' ? (wallets.data?.find((w) => w.id === x.wallet_id)?.name ?? t('allocation_needs_wallet')) : t('reserved') + (x.archived ? ` · ${t('archived')}` : '')}
              onPress={() => router.push({ pathname: '/allocation-category-form', params: { id: x.id } })}
            />
          ))}
        </Card>
        <Button title={t('templates')} icon="sliders" variant="secondary" onPress={() => router.push('/templates')} />

        <SectionTitle>{t('allocationHistory')}</SectionTitle>
        <Card>
          {(hist.data ?? []).map((a) => (
            <ListItem
              key={a.id}
              icon={a.kind === 'transfer' ? 'archive' : a.kind === 'release' ? 'unlock' : 'lock'}
              color={a.color ?? undefined}
              title={lang === 'ar' ? a.category_name_ar ?? a.category_name : a.category_name}
              subtitle={`${a.date} · ${a.kind === 'release' ? t('release') : a.kind === 'transfer' ? t('savings') : t('reserved')}`}
              right={<Money minor={a.kind === 'release' ? -a.amount : a.amount} currency={a.currency} size={13} />}
              onPress={() => confirm(t('undo'), `${a.category_name} · ${formatMoney(a.amount, a.currency, lang)}`, async () => {
                try { await deleteAllocation(requireDb(), a.id); invalidateAll(); } catch (e) { showError(e); }
              })}
            />
          ))}
          {!hist.data?.length ? <T muted>—</T> : null}
        </Card>
      </Screen>
    </View>
  );
}

