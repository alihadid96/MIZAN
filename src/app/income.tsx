import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { incomeBySource, listIncomeSources, sourceSummary } from '../core/engine';
import { today } from '../core/util';
import { useT } from '../i18n';
import { useSettings } from '../state/queries';
import { useDbQuery } from '../state/session';
import { Banner, Button, Card, Empty, Fab, Money, Progress, Row, Screen, SectionTitle, T } from '../ui/components';
import { currentMonth, PeriodPicker, type Period } from '../ui/PeriodPicker';
import { space, useColors } from '../ui/theme';

export default function IncomeScreen() {
  const t = useT();
  const c = useColors();
  const s = useSettings();
  const d = today();
  const [period, setPeriod] = useState<Period>(currentMonth());
  const sources = useDbQuery(['sources', 'summary', d], async (db) => {
    const list = await listIncomeSources(db);
    return Promise.all(list.map((x) => sourceSummary(db, x, d)));
  });
  const cmp = useDbQuery(['bysrc', s.baseCurrency, period.from, period.to], (db) => incomeBySource(db, period.from, period.to, s.baseCurrency));

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Banner tone="info" text={t('expectedNotCash')} />
        <Button title={t('recordPayment')} icon="download" onPress={() => router.push('/income-record')} style={{ marginBottom: space.md }} />
        {sources.data?.length ? (
          sources.data.map((x) => (
            <Card key={x.source.id} onPress={() => router.push({ pathname: '/income-source/[id]', params: { id: x.source.id } })} style={x.source.active ? undefined : { opacity: 0.6 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <T weight="700">{x.source.name}</T>
                  <T size={12} muted>{t(`src_${x.source.type}`)}{x.source.payer ? ` · ${x.source.payer}` : ''}{x.source.active ? '' : ` · ${t('inactive')}`}</T>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <T size={11} muted>{t('receivedThisMonth')}</T>
                  <Money minor={x.thisMonth} currency={x.source.currency} color={c.income} />
                </View>
              </Row>
              {x.expectedThisMonth ? (
                <>
                  <Progress ratio={x.thisMonth / x.expectedThisMonth} color={c.income} />
                  <T size={11} muted>{t('expectedThisMonth')}: </T>
                  <Money minor={x.expectedThisMonth} currency={x.source.currency} size={12} weight="400" />
                </>
              ) : null}
              <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
                <T size={11} muted>{t('receivedThisYear')}</T>
                <Money minor={x.thisYear} currency={x.source.currency} size={12} weight="400" />
              </Row>
            </Card>
          ))
        ) : (
          <Empty text={t('newSource')} icon="briefcase" />
        )}

        <SectionTitle>{t('compareSources')}</SectionTitle>
        <PeriodPicker value={period} onChange={setPeriod} />
        <Card>
          {cmp.data?.items.length ? (
            <>
              {cmp.data.items.map((i) => (
                <View key={i.source_id ?? 'none'} style={{ marginBottom: 6 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <T size={13} style={{ flex: 1 }}>{i.name ?? t('unlinked')}</T>
                    <Money minor={i.total} currency={s.baseCurrency} size={13} />
                    <T size={11} muted style={{ width: 40, textAlign: 'right' }}>{Math.round(i.share * 100)}%</T>
                  </Row>
                  <Progress ratio={i.share} color={c.income} />
                </View>
              ))}
              <Row style={{ justifyContent: 'space-between' }}>
                <T weight="700">{t('total')}</T>
                <Money minor={cmp.data.total} currency={s.baseCurrency} weight="700" />
              </Row>
              {!cmp.data.complete ? <T size={11} color={c.warn}>{t('missingRates', { c: cmp.data.missing.join(', ') })}</T> : null}
            </>
          ) : <T muted>{t('noTransactions')}</T>}
        </Card>
      </Screen>
      <Fab onPress={() => router.push('/income-source-form')} />
    </View>
  );
}
