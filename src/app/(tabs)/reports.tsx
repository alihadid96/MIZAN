import React, { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { byCategoryIn, cashFlowIn, forecast, monthlySeries } from '../../core/engine';
import { endOfMonth, startOfMonth, today } from '../../core/util';
import { useLang, useT } from '../../i18n';
import { catLabel, useSettings } from '../../state/queries';
import { useDbQuery } from '../../state/session';
import { IncomeExpenseBars, LineChart } from '../../ui/charts';
import { Banner, Card, Chips, Money, Progress, Row, Screen, SectionTitle, T } from '../../ui/components';
import { space, useColors } from '../../ui/theme';

export default function Reports() {
  const t = useT();
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const { width } = useWindowDimensions();
  const [cur, setCur] = useState(s.baseCurrency);
  const d = today();
  const from = startOfMonth(d);
  const to = endOfMonth(d);
  const chartW = width - space.lg * 4;

  const series = useDbQuery(['series', cur, d], (db) => monthlySeries(db, d, 6, cur));
  const cf = useDbQuery(['cf', cur, from, to], (db) => cashFlowIn(db, from, to, cur));
  const exp = useDbQuery(['bycat', 'expense', cur, from], (db) => byCategoryIn(db, 'expense', from, to, cur));
  const inc = useDbQuery(['bycat', 'income', cur, from], (db) => byCategoryIn(db, 'income', from, to, cur));
  const fc = useDbQuery(['forecast', cur, d], (db) => forecast(db, d, cur, 90));

  const incomplete = (series.data?.some((p) => !p.complete) ?? false) || (cf.data && !cf.data.complete) || (fc.data && !fc.data.complete);
  const expTotal = (exp.data ?? []).reduce((a, x) => a + x.converted.total, 0) || 1;

  return (
    <Screen>
      <Chips label={t('reportCurrency')} value={cur} onChange={setCur} options={s.currencies.map((x) => ({ value: x, label: x }))} />
      {incomplete ? <Banner text={t('incomplete')} /> : null}

      <SectionTitle>{t('cashFlow')} · {t('last6Months')}</SectionTitle>
      <Card>
        {series.data ? <IncomeExpenseBars width={chartW} data={series.data.map((p) => ({ label: p.month.slice(5), income: p.income, expense: p.expense }))} /> : null}
        {cf.data ? (
          <Row style={{ justifyContent: 'space-between', marginTop: space.sm }}>
            <Money minor={cf.data.income.total} currency={cur} sign="income" size={13} />
            <Money minor={cf.data.expense.total} currency={cur} sign="expense" size={13} />
            <Money minor={cf.data.net} currency={cur} sign="auto" size={13} />
          </Row>
        ) : null}
      </Card>

      <SectionTitle>{t('byCategory')}</SectionTitle>
      <Card>
        {(exp.data ?? []).map((x) => (
          <View key={x.category_id ?? 'none'} style={{ marginBottom: space.sm }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T>{x.category_id ? catLabel(x, lang) : t('uncategorized')}</T>
              <Money minor={x.converted.total} currency={cur} size={13} />
            </Row>
            <Progress ratio={x.converted.total / expTotal} color={x.color ?? c.primary} />
          </View>
        ))}
        {!exp.data?.length ? <T muted>{t('noTransactions')}</T> : null}
      </Card>

      <SectionTitle>{t('incomeByCategory')}</SectionTitle>
      <Card>
        {(inc.data ?? []).map((x) => (
          <Row key={x.category_id ?? 'none'} style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
            <T>{x.category_id ? catLabel(x, lang) : t('uncategorized')}</T>
            <Money minor={x.converted.total} currency={cur} size={13} sign="income" />
          </Row>
        ))}
        {!inc.data?.length ? <T muted>{t('noTransactions')}</T> : null}
      </Card>

      <SectionTitle>{t('forecastTitle')}</SectionTitle>
      <Card>
        {fc.data ? (
          <>
            <LineChart width={chartW} values={fc.data.points.map((p) => p.balance)} />
            <Row style={{ justifyContent: 'space-between', marginTop: space.sm }}>
              <T size={12} muted>{fc.data.points[0]?.date}</T>
              <Money minor={fc.data.points[fc.data.points.length - 1]?.balance ?? 0} currency={cur} size={13} weight="700" />
            </Row>
            <T size={12} muted>{t('avgDaily', { a: '' })}</T>
            <Money minor={fc.data.avgDailyNet} currency={cur} size={12} sign="auto" />
          </>
        ) : null}
      </Card>
    </Screen>
  );
}
