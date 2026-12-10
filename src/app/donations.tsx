import { router } from 'expo-router';
import React, { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { donationsByMonth, donationStats, getPeriod, listTransactions } from '../core/engine';
import { today } from '../core/util';
import { useT } from '../i18n';
import { useSettings } from '../state/queries';
import { useDbQuery } from '../state/session';
import { SimpleBars } from '../ui/charts';
import { Banner, Card, Fab, Money, Progress, Row, Screen, SectionTitle, T } from '../ui/components';
import { currentMonth, PeriodPicker, type Period } from '../ui/PeriodPicker';
import { TxItem } from '../ui/TxItem';
import { space, useColors } from '../ui/theme';

export default function Donations() {
  const t = useT();
  const c = useColors();
  const s = useSettings();
  const { width } = useWindowDimensions();
  const d = today();
  const cur = s.baseCurrency;
  const [period, setPeriod] = useState<Period>(currentMonth());
  const month = useDbQuery(['don', cur, d.slice(0, 7)], (db) => donationStats(db, `${d.slice(0, 7)}-01`, `${d.slice(0, 7)}-31`, cur));
  const year = useDbQuery(['don', cur, d.slice(0, 4)], (db) => donationStats(db, `${d.slice(0, 4)}-01-01`, `${d.slice(0, 4)}-12-31`, cur));
  const stats = useDbQuery(['don', cur, period.from, period.to], (db) => donationStats(db, period.from, period.to, cur));
  const byMonth = useDbQuery(['don-month', cur, d.slice(0, 4)], (db) => donationsByMonth(db, d.slice(0, 4), cur));
  const target = useDbQuery(['period', d.slice(0, 7), cur], (db) => getPeriod(db, d.slice(0, 7), cur));
  const list = useDbQuery(['tx', 'donations', period.from, period.to], (db) => listTransactions(db, { donationsOnly: true, from: period.from, to: period.to }));
  const goal = target.data?.donation_target;

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Banner tone="info" text={t('donationsAreExpenses')} />
        <Row gap={space.sm}>
          <Card style={{ flex: 1 }}>
            <T size={11} muted>{t('donationsThisMonth')}</T>
            <Money minor={month.data?.total ?? 0} currency={cur} weight="700" />
            {goal ? <><Progress ratio={(month.data?.total ?? 0) / goal} color={c.income} /><T size={10} muted>{t('donationTarget')}</T></> : null}
          </Card>
          <Card style={{ flex: 1 }}>
            <T size={11} muted>{t('donationsThisYear')}</T>
            <Money minor={year.data?.total ?? 0} currency={cur} weight="700" />
          </Card>
        </Row>
        <SectionTitle>{t('donationsOverTime')}</SectionTitle>
        <Card>{byMonth.data ? <SimpleBars width={width - space.lg * 4} data={byMonth.data.map((m) => ({ label: m.month.slice(5), value: m.total }))} color={c.income} /> : null}</Card>

        <PeriodPicker value={period} onChange={setPeriod} />
        <SectionTitle>{t('byRecipient')}</SectionTitle>
        <Card>
          {(stats.data?.byRecipient ?? []).map((r) => (
            <Row key={r.recipient} style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
              <T size={13} style={{ flex: 1 }}>{r.recipient} ({r.count})</T>
              <Money minor={r.total} currency={cur} size={13} />
            </Row>
          ))}
          {!stats.data?.byRecipient.length ? <T muted>—</T> : null}
        </Card>
        <SectionTitle>{t('byType')}</SectionTitle>
        <Card>
          {(stats.data?.byType ?? []).map((r) => (
            <Row key={r.type} style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
              <T size={13}>{t(`dt_${r.type}`)}</T>
              <Money minor={r.total} currency={cur} size={13} />
            </Row>
          ))}
        </Card>
        {stats.data && !stats.data.complete ? <Banner text={t('missingRates', { c: stats.data.missing.join(', ') })} /> : null}
        <SectionTitle>{t('tabTransactions')}</SectionTitle>
        <Card>{(list.data ?? []).map((tx) => <TxItem key={tx.id} tx={tx} catName={tx.payee ?? tx.category_name} />)}</Card>
      </Screen>
      <Fab onPress={() => router.push('/donation-form')} />
    </View>
  );
}
