import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, useWindowDimensions, View } from 'react-native';
import {
  allocationDistribution, byCategoryIn, confirmOccurrence, financialPosition, generateInsights, incomeBySource, listBudgetStatus,
  listCommitments, listTransactions, monthlySeries, periodSummary, pendingOccurrences, safeDailySpend, savingsSeries, skipOccurrence,
} from '../../core/engine';
import { formatMoney } from '../../core/money';
import { addDays, today } from '../../core/util';
import { useLang, useT } from '../../i18n';
import { catLabel, showError, useSettings } from '../../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../../state/session';
import { IncomeExpenseBars, LineChart } from '../../ui/charts';
import { Banner, Button, Card, Empty, Fab, Money, Progress, Row, Screen, SectionTitle, T } from '../../ui/components';
import { currentMonth, PeriodPicker, type Period } from '../../ui/PeriodPicker';
import { TxItem } from '../../ui/TxItem';
import { space, useColors } from '../../ui/theme';

function StatCard({ label, minor, currency, color, onPress, sub }: { label: string; minor: number; currency: string; color?: string; onPress?: () => void; sub?: string }) {
  return (
    <Card style={{ flexBasis: '48%', flexGrow: 1, marginBottom: space.sm, padding: space.md }} onPress={onPress}>
      <T size={12} muted numberOfLines={1}>{label}</T>
      <Money minor={minor} currency={currency} weight="700" size={15} color={color} />
      {sub ? <T size={10} muted numberOfLines={1}>{sub}</T> : null}
    </Card>
  );
}

function ShareList({ items, currency }: { items: { label: string; value: number; color?: string | null }[]; currency: string }) {
  const total = items.reduce((s, i) => s + Math.max(0, i.value), 0) || 1;
  return (
    <View>
      {items.map((i, k) => (
        <View key={k} style={{ marginBottom: 6 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T size={13} numberOfLines={1} style={{ flex: 1 }}>{i.label}</T>
            <Money minor={i.value} currency={currency} size={13} />
            <T size={11} muted style={{ width: 40, textAlign: 'right' }}>{Math.round((Math.max(0, i.value) / total) * 100)}%</T>
          </Row>
          <Progress ratio={Math.max(0, i.value) / total} color={i.color ?? undefined} />
        </View>
      ))}
    </View>
  );
}

export default function Dashboard() {
  const t = useT();
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const { width } = useWindowDimensions();
  const chartW = width - space.lg * 4;
  const d = today();
  const base = s.baseCurrency;
  const [period, setPeriod] = useState<Period>(currentMonth());
  const { from, to } = period;
  const asOf = to < d ? to : d;

  const pos = useDbQuery(['pos', base, asOf], (db) => financialPosition(db, base, asOf));
  const sum = useDbQuery(['sum', base, from, to], (db) => periodSummary(db, from, to, base));
  const src = useDbQuery(['bysrc', base, from, to], (db) => incomeBySource(db, from, to, base));
  const exp = useDbQuery(['bycat', 'expense', base, from, to], (db) => byCategoryIn(db, 'expense', from, to, base));
  const dist = useDbQuery(['dist', from, to], (db) => allocationDistribution(db, from, to));
  const series = useDbQuery(['series', base, asOf], (db) => monthlySeries(db, asOf, 6, base));
  const sav = useDbQuery(['savseries', base, asOf], (db) => savingsSeries(db, asOf, 6, base));
  const insights = useDbQuery(['insights', base, d], (db) => generateInsights(db, d, base));
  const safe = useDbQuery(['safe', base, d], (db) => safeDailySpend(db, d, base));
  const pending = useDbQuery(['pending', d], (db) => pendingOccurrences(db, d));
  const bills = useDbQuery(['commit', 'upcoming', d], (db) => listCommitments(db, { status: 'open', to: addDays(d, 14) }, d));
  const budgets = useDbQuery(['budgets', d], (db) => listBudgetStatus(db, d, s.weekStartsOn));
  const recent = useDbQuery(['tx', 'recent'], (db) => listTransactions(db, { limit: 6 }));

  const p = pos.data;
  const sm = sum.data;
  const missing = [...new Set([...(p?.missingRates ?? []), ...(sm?.missing ?? [])])];
  const fmt = (m: number) => formatMoney(m, base, lang);

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Card style={{ backgroundColor: c.primary, borderColor: c.primary }}>
          <T color={c.primaryText} size={13}>{t('netWorth')} · {base}</T>
          {p ? <Money minor={p.netWorth} currency={base} size={30} weight="800" color={c.primaryText} /> : <T color={c.primaryText}>…</T>}
          {p ? (
            <Row style={{ marginTop: space.sm, justifyContent: 'space-between' }}>
              <View><T size={11} color={c.primaryText}>{t('cashBank')}</T><Money minor={p.cashBank} currency={base} size={13} color={c.primaryText} /></View>
              <View><T size={11} color={c.primaryText}>{t('totalSavings')}</T><Money minor={p.savings} currency={base} size={13} color={c.primaryText} /></View>
              <View><T size={11} color={c.primaryText}>{t('receivables')}</T><Money minor={p.receivables} currency={base} size={13} color={c.primaryText} /></View>
            </Row>
          ) : null}
        </Card>

        {missing.length ? <Banner text={t('missingRates', { c: missing.join(', ') })} action={t('addRate')} onAction={() => router.push('/rates')} /> : null}

        <Row gap={space.sm} style={{ marginBottom: space.sm }}>
          <Button title={t('recordIncome')} icon="arrow-down-left" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/income-record')} />
          <Button title={t('recordExpense')} icon="arrow-up-right" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/tx')} />
          <Button title={t('allocate')} icon="pie-chart" variant="secondary" style={{ flex: 1 }} onPress={() => router.push('/allocate')} />
        </Row>

        <PeriodPicker value={period} onChange={setPeriod} />

        {p && sm ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <StatCard label={t('totalAssets')} minor={p.totalAssets} currency={base} />
            <StatCard label={t('availableBalance')} minor={p.available} currency={base} color={p.available < 0 ? c.expense : undefined} onPress={() => router.push('/allocations')} />
            <StatCard label={t('monthlyIncome')} minor={sm.income} currency={base} color={c.income} onPress={() => router.push('/income')} />
            <StatCard label={t('monthlyExpenses')} minor={sm.expenses} currency={base} color={c.expense} />
            <StatCard label={t('monthlySavings')} minor={sm.savedNet} currency={base} onPress={() => router.push('/savings')} sub={sm.savingsRate != null ? `${Math.round(sm.savingsRate * 100)}%` : undefined} />
            <StatCard label={t('totalDonations')} minor={sm.donations} currency={base} onPress={() => router.push('/donations')} />
            <StatCard label={t('reservedMoney')} minor={p.reserved} currency={base} onPress={() => router.push('/allocations')} />
            <StatCard label={t('unallocatedMoney')} minor={sm.unallocatedIncome} currency={base} onPress={() => router.push('/allocate')} />
            <StatCard label={t('outstandingDebts')} minor={p.liabilities} currency={base} color={p.liabilities ? c.expense : undefined} onPress={() => router.push('/debts')} />
            <StatCard label={t('safeToSpend')} minor={safe.data?.perDay ?? 0} currency={base} sub={safe.data ? t('daysLeft', { n: safe.data.daysLeft }) : undefined} />
          </View>
        ) : null}

        {pending.data?.length ? (
          <>
            <SectionTitle>{t('pendingIncome')}</SectionTitle>
            <Card>
              <T size={12} muted style={{ marginBottom: 6 }}>{t('expectedNotCash')}</T>
              {pending.data.slice(0, 5).map((o) => (
                <Row key={o.rule.id + o.date} style={{ justifyContent: 'space-between', paddingVertical: 6 }}>
                  <View style={{ flex: 1 }}>
                    <T weight="600">{o.rule.note || t(`type_${o.rule.type}`)}</T>
                    <T size={12} muted>{o.date}</T>
                  </View>
                  <Button title={t('confirmReceived')} variant="secondary" onPress={async () => {
                    try { await confirmOccurrence(requireDb(), o.rule.id, o.date); invalidateAll(); } catch (e) { showError(e); }
                  }} />
                  <Button title={t('skip2')} variant="ghost" onPress={async () => {
                    try { await skipOccurrence(requireDb(), o.rule.id, o.date); invalidateAll(); } catch (e) { showError(e); }
                  }} />
                </Row>
              ))}
            </Card>
          </>
        ) : null}

        <SectionTitle>{t('insights')}</SectionTitle>
        <Card>
          {insights.data?.length ? (
            insights.data.map((i, k) => {
              const vars = { ...i.vars };
              for (const m of i.money ?? []) vars[m] = fmt(Number(vars[m]));
              return (
                <Row key={k} style={{ paddingVertical: 4, alignItems: 'flex-start' }}>
                  <T color={i.tone === 'good' ? c.income : i.tone === 'warn' ? c.warn : c.primary}>●</T>
                  <T size={13} style={{ flex: 1 }}>{t(i.key, vars)}</T>
                </Row>
              );
            })
          ) : (
            <T muted size={13}>{t('noInsights')}</T>
          )}
        </Card>

        {bills.data?.length ? (
          <>
            <SectionTitle action={t('seeAll')} onAction={() => router.push('/commitments')}>{t('commitments')}</SectionTitle>
            <Card>
              {bills.data.slice(0, 4).map((b) => (
                <Row key={b.id} style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
                  <T size={13} color={b.overdue ? c.expense : undefined}>{b.due_date} · {b.name}</T>
                  <Money minor={b.remaining} currency={b.currency} size={13} />
                </Row>
              ))}
            </Card>
          </>
        ) : null}

        <SectionTitle action={t('seeAll')} onAction={() => router.push('/income')}>{t('incomeBySourceTitle')}</SectionTitle>
        <Card>
          {src.data?.items.length ? (
            <>
              <ShareList currency={base} items={src.data.items.map((i) => ({ label: i.name ?? t('unlinked'), value: i.total }))} />
              <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
                <T weight="700">{t('total')}</T>
                <Money minor={src.data.total} currency={base} weight="700" />
              </Row>
            </>
          ) : <T muted>{t('noTransactions')}</T>}
        </Card>

        <SectionTitle>{t('expensesByCategory')}</SectionTitle>
        <Card>
          {exp.data?.length ? (
            <ShareList currency={base} items={exp.data.slice(0, 8).map((x) => ({ label: x.category_id ? catLabel(x, lang) : t('uncategorized'), value: x.converted.total, color: x.color }))} />
          ) : <T muted>{t('noTransactions')}</T>}
        </Card>

        <SectionTitle>{t('incomeVsExpenses')}</SectionTitle>
        <Card>
          {series.data ? <IncomeExpenseBars width={chartW} data={series.data.map((m) => ({ label: m.month.slice(5), income: m.income, expense: m.expense }))} /> : null}
        </Card>

        <SectionTitle>{t('savingsGrowth')}</SectionTitle>
        <Card>
          {sav.data ? <LineChart width={chartW} values={sav.data.map((x) => x.savings)} /> : null}
          {sav.data ? <Row style={{ justifyContent: 'space-between' }}><T size={11} muted>{sav.data[0]?.month}</T><T size={11} muted>{sav.data[sav.data.length - 1]?.month}</T></Row> : null}
        </Card>

        {dist.data?.length ? (
          <>
            <SectionTitle>{t('allocationDistribution')}</SectionTitle>
            <Card>
              {dist.data.map((x, k) => (
                <Row key={k} style={{ justifyContent: 'space-between', paddingVertical: 3 }}>
                  <T size={13} color={x.color ?? undefined}>● </T>
                  <T size={13} style={{ flex: 1 }}>{lang === 'ar' ? x.name_ar ?? x.name : x.name}</T>
                  <Money minor={x.total} currency={x.currency} size={13} />
                </Row>
              ))}
            </Card>
          </>
        ) : null}

        {budgets.data?.length ? (
          <>
            <SectionTitle action={t('seeAll')} onAction={() => router.push('/budgets')}>{t('budgetsOverview')}</SectionTitle>
            <Card>
              {budgets.data.slice(0, 4).map((b) => (
                <View key={b.budget.id} style={{ marginBottom: space.sm }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <T weight="600">{b.budget.name}</T>
                    <Money minor={b.remaining} currency={b.budget.currency} size={13} sign={b.remaining < 0 ? 'auto' : undefined} />
                  </Row>
                  <Progress ratio={b.ratio} />
                </View>
              ))}
            </Card>
          </>
        ) : null}

        <SectionTitle action={t('seeAll')} onAction={() => router.push('/(tabs)/transactions')}>{t('recent')}</SectionTitle>
        <Card>
          {recent.data?.length ? recent.data.map((tx) => <TxItem key={tx.id} tx={tx} catName={tx.category_name ? catLabel({ name: tx.category_name, name_ar: tx.category_name_ar }, lang) : tx.source_name} />) : (
            <>
              <Empty text={t('noTransactions')} />
              <Button title={t('newWallet')} variant="secondary" icon="plus" onPress={() => router.push('/wallet-form')} />
            </>
          )}
        </Card>
      </Screen>
      <Fab onPress={() => Alert.alert(t('add'), undefined, [
        { text: t('recordIncome'), onPress: () => router.push('/income-record') },
        { text: t('recordExpense'), onPress: () => router.push('/tx') },
        { text: t('type_transfer'), onPress: () => router.push({ pathname: '/tx', params: { type: 'transfer' } }) },
        { text: t('newDonation'), onPress: () => router.push('/donation-form') },
        { text: t('cancel'), style: 'cancel' },
      ])} />
    </View>
  );
}
