import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import {
  cashFlowIn, dailyLimitStatus, listBudgetStatus, listTransactions, netWorth, safeDailySpend, upcomingOccurrences,
} from '../../core/engine';
import { addDays, today } from '../../core/util';
import { useLang, useT } from '../../i18n';
import { catLabel, useSettings } from '../../state/queries';
import { useDbQuery } from '../../state/session';
import { Banner, Button, Card, Empty, Fab, Money, Progress, Row, Screen, SectionTitle, T } from '../../ui/components';
import { TxItem } from '../../ui/TxItem';
import { space, useColors } from '../../ui/theme';

export default function Dashboard() {
  const t = useT();
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const d = today();
  const month = d.slice(0, 7);
  const base = s.baseCurrency;

  const nw = useDbQuery(['nw', base, d], (db) => netWorth(db, base, d));
  const cf = useDbQuery(['cf', base, month], (db) => cashFlowIn(db, `${month}-01`, d, base));
  const safe = useDbQuery(['safe', base, d], (db) => safeDailySpend(db, d, base));
  const limit = useDbQuery(['limit', s.dailyLimit, s.dailyLimitCurrency, d], (db) =>
    s.dailyLimit ? dailyLimitStatus(db, s.dailyLimit, s.dailyLimitCurrency ?? base, d) : Promise.resolve(null),
  );
  const recent = useDbQuery(['tx', 'recent'], (db) => listTransactions(db, { limit: 6 }));
  const budgets = useDbQuery(['budgets', d], (db) => listBudgetStatus(db, d, s.weekStartsOn));
  const upcoming = useDbQuery(['upcoming', d], (db) => upcomingOccurrences(db, addDays(d, 14)));

  const missing = nw.data?.missingRates ?? [];

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Card style={{ backgroundColor: c.primary, borderColor: c.primary }}>
          <T color={c.primaryText} size={13}>{t('netWorth')} · {base}</T>
          {nw.data ? <Money minor={nw.data.netWorth} currency={base} size={30} weight="800" color={c.primaryText} /> : <T color={c.primaryText}>…</T>}
          {nw.data ? (
            <Row style={{ marginTop: space.sm, justifyContent: 'space-between' }}>
              <View>
                <T size={11} color={c.primaryText}>{t('assets')}</T>
                <Money minor={nw.data.assets} currency={base} size={13} color={c.primaryText} />
              </View>
              <View>
                <T size={11} color={c.primaryText}>{t('receivables')}</T>
                <Money minor={nw.data.receivables} currency={base} size={13} color={c.primaryText} />
              </View>
              <View>
                <T size={11} color={c.primaryText}>{t('liabilities')}</T>
                <Money minor={nw.data.liabilities} currency={base} size={13} color={c.primaryText} />
              </View>
            </Row>
          ) : null}
        </Card>

        {missing.length ? <Banner text={t('missingRates', { c: missing.join(', ') })} action={t('addRate')} onAction={() => router.push('/rates')} /> : null}

        <Card>
          <T weight="700" style={{ marginBottom: space.sm }}>{t('thisMonth')}</T>
          {cf.data ? (
            <Row style={{ justifyContent: 'space-between' }}>
              <View>
                <T size={12} muted>{t('income')}</T>
                <Money minor={cf.data.income.total} currency={base} sign="income" />
              </View>
              <View>
                <T size={12} muted>{t('expenses')}</T>
                <Money minor={cf.data.expense.total} currency={base} sign="expense" />
              </View>
              <View>
                <T size={12} muted>{t('net')}</T>
                <Money minor={cf.data.net} currency={base} sign="auto" />
              </View>
            </Row>
          ) : null}
          {cf.data && !cf.data.complete ? <T size={11} color={c.warn} style={{ marginTop: 6 }}>{t('incomplete')}</T> : null}
        </Card>

        <Row gap={space.md}>
          <Card style={{ flex: 1 }}>
            <T size={12} muted>{t('safeToSpend')}</T>
            {safe.data ? <Money minor={safe.data.perDay} currency={base} weight="700" /> : null}
            {safe.data ? <T size={11} muted>{t('daysLeft', { n: safe.data.daysLeft })}</T> : null}
          </Card>
          {limit.data ? (
            <Card style={{ flex: 1 }}>
              <T size={12} muted>{t('remainingToday')}</T>
              <Money minor={limit.data.remainingToday} currency={limit.data.currency} weight="700" sign={limit.data.remainingToday < 0 ? 'auto' : undefined} />
              <Progress ratio={limit.data.spentToday / Math.max(1, limit.data.limit)} />
            </Card>
          ) : null}
        </Row>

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

        {upcoming.data?.length ? (
          <>
            <SectionTitle>{t('upcoming')}</SectionTitle>
            <Card>
              {upcoming.data.slice(0, 4).map((u, i) => (
                <Row key={i} style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
                  <T size={13}>{u.date} · {u.rule.note || t(`type_${u.rule.type}`)}</T>
                  <T size={13} color={u.rule.type === 'income' ? c.income : u.rule.type === 'expense' ? c.expense : c.transfer}>{t(`freq_${u.rule.frequency}`)}</T>
                </Row>
              ))}
            </Card>
          </>
        ) : null}

        <SectionTitle action={t('seeAll')} onAction={() => router.push('/(tabs)/transactions')}>{t('recent')}</SectionTitle>
        <Card>
          {recent.data?.length ? recent.data.map((tx) => <TxItem key={tx.id} tx={tx} catName={tx.category_name ? catLabel({ name: tx.category_name, name_ar: tx.category_name_ar }, lang) : null} />) : (
            <>
              <Empty text={t('noTransactions')} />
              <Button title={t('newWallet')} variant="secondary" icon="plus" onPress={() => router.push('/wallet-form')} />
            </>
          )}
        </Card>
      </Screen>
      <Fab onPress={() => router.push('/tx')} />
    </View>
  );
}
