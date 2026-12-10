import { router } from 'expo-router';
import React from 'react';
import { useWindowDimensions, View } from 'react-native';
import { listGoals, listWallets, periodSummary, savingsSeries } from '../core/engine';
import { formatMoney } from '../core/money';
import { endOfMonth, startOfMonth, today } from '../core/util';
import { useLang, useT } from '../i18n';
import { useSettings } from '../state/queries';
import { useDbQuery } from '../state/session';
import { LineChart } from '../ui/charts';
import { Button, Card, Empty, Fab, Money, Progress, Row, Screen, SectionTitle, T } from '../ui/components';
import { space } from '../ui/theme';

/** Savings accounts (wallets of type Savings: balance = ledger) + goals inside them. */
export default function Savings() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const { width } = useWindowDimensions();
  const d = today();
  const accounts = useDbQuery(['wallets', 'savings'], async (db) => (await listWallets(db)).filter((w) => w.kind === 'savings').sort((a, b) => b.priority - a.priority));
  const goals = useDbQuery(['goals', d], (db) => listGoals(db, d));
  const series = useDbQuery(['savseries', s.baseCurrency, d], (db) => savingsSeries(db, d, 12, s.baseCurrency));
  const month = useDbQuery(['sum', s.baseCurrency, startOfMonth(d), endOfMonth(d)], (db) => periodSummary(db, startOfMonth(d), endOfMonth(d), s.baseCurrency));
  const year = useDbQuery(['sum', s.baseCurrency, `${d.slice(0, 4)}-01-01`, `${d.slice(0, 4)}-12-31`], (db) => periodSummary(db, `${d.slice(0, 4)}-01-01`, `${d.slice(0, 4)}-12-31`, s.baseCurrency));
  const totalNow = series.data?.[series.data.length - 1]?.savings ?? 0;

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Card>
          <T size={12} muted>{t('totalSavings')} · {s.baseCurrency}</T>
          <Money minor={totalNow} currency={s.baseCurrency} size={26} weight="800" />
          <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
            <View><T size={11} muted>{t('thisMonth')}</T><Money minor={month.data?.savedNet ?? 0} currency={s.baseCurrency} size={13} sign="auto" /></View>
            <View><T size={11} muted>{t('receivedThisYear')}</T><Money minor={year.data?.savedNet ?? 0} currency={s.baseCurrency} size={13} sign="auto" /></View>
          </Row>
          {series.data ? <LineChart width={width - space.lg * 4} values={series.data.map((x) => x.savings)} height={100} /> : null}
        </Card>
        <Row gap={space.sm} style={{ marginBottom: space.md }}>
          <Button title={t('deposit')} icon="plus" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/savings-move', params: { mode: 'in' } })} />
          <Button title={t('withdraw')} icon="minus" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/savings-move', params: { mode: 'out' } })} />
          <Button title={t('moveBetween')} icon="repeat" variant="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/savings-move', params: { mode: 'between' } })} />
        </Row>

        <SectionTitle>{t('savingsAccounts')}</SectionTitle>
        {accounts.data?.length ? accounts.data.map((w) => (
          <Card key={w.id} onPress={() => router.push({ pathname: '/wallet/[id]', params: { id: w.id } })}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T weight="700">{w.name}</T>
                <T size={11} muted>{t(`sv_${w.savings_type ?? 'general'}`)}{w.priority ? ` · ${t('priority')} ${w.priority}` : ''}{w.target_date ? ` · ${w.target_date}` : ''}</T>
              </View>
              <Money minor={w.balance} currency={w.currency} weight="700" />
            </Row>
            {w.target_amount ? (
              <>
                <Progress ratio={w.balance / w.target_amount} />
                <T size={11} muted>{Math.round((w.balance / w.target_amount) * 100)}% · {t('target')}: {formatMoney(w.target_amount, w.currency, lang)}</T>
              </>
            ) : null}
            {w.description ? <T size={12} muted>{w.description}</T> : null}
          </Card>
        )) : <Empty text={t('newSavingsAccount')} icon="archive" />}

        {goals.data?.length ? (
          <>
            <SectionTitle action={t('newGoal')} onAction={() => router.push('/goal-form')}>{t('goalsInAccounts')}</SectionTitle>
            {goals.data.map((g) => (
              <Card key={g.goal.id} onPress={() => router.push({ pathname: '/goal-form', params: { id: g.goal.id } })}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <T weight="700">{g.goal.name}</T>
                  <T muted size={12}>{Math.round(g.ratio * 100)}%</T>
                </Row>
                <Progress ratio={g.ratio} />
                <Row style={{ justifyContent: 'space-between' }}>
                  <Money minor={g.saved} currency={g.currency} size={13} />
                  <Money minor={g.goal.target_amount} currency={g.currency} size={13} weight="400" />
                </Row>
                {g.monthlyNeeded ? <T size={12} muted>{t('perMonthNeeded', { a: formatMoney(g.monthlyNeeded, g.currency, lang) })} · {g.goal.target_date}</T> : null}
                <Row gap={space.sm} style={{ marginTop: space.sm }}>
                  <Button title={t('contribute')} icon="plus" variant="secondary" onPress={() => router.push({ pathname: '/goal-move', params: { id: g.goal.id, mode: 'in' } })} />
                  <Button title={t('withdraw')} icon="minus" variant="ghost" onPress={() => router.push({ pathname: '/goal-move', params: { id: g.goal.id, mode: 'out' } })} />
                </Row>
              </Card>
            ))}
          </>
        ) : (
          <Button title={t('newGoal')} variant="ghost" icon="target" onPress={() => router.push('/goal-form')} />
        )}
      </Screen>
      <Fab onPress={() => router.push({ pathname: '/wallet-form', params: { kind: 'savings' } })} />
    </View>
  );
}

