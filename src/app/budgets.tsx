import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { listBudgetStatus } from '../core/engine';
import { today } from '../core/util';
import { useT } from '../i18n';
import { useSettings } from '../state/queries';
import { useDbQuery } from '../state/session';
import { Card, Empty, Fab, Money, Progress, Row, Screen, T } from '../ui/components';
import { useColors } from '../ui/theme';

export default function Budgets() {
  const t = useT();
  const c = useColors();
  const s = useSettings();
  const q = useDbQuery(['budgets', today()], (db) => listBudgetStatus(db, today(), s.weekStartsOn));
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        {q.data?.length ? (
          q.data.map((b) => (
            <Card key={b.budget.id} onPress={() => router.push({ pathname: '/budget-form', params: { id: b.budget.id } })}>
              <Row style={{ justifyContent: 'space-between' }}>
                <T weight="700">{b.budget.name}</T>
                <T muted size={12}>{t(`period_${b.budget.period}`)} · {b.from} → {b.to}</T>
              </Row>
              <Progress ratio={b.ratio} />
              <Row style={{ justifyContent: 'space-between' }}>
                <View>
                  <T size={12} muted>{t('spent')}</T>
                  <Money minor={b.spent} currency={b.budget.currency} size={13} />
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <T size={12} muted>{t('remaining')}</T>
                  <Money minor={b.remaining} currency={b.budget.currency} size={13} sign={b.remaining < 0 ? 'auto' : undefined} />
                </View>
              </Row>
              {Object.keys(b.unconverted).length ? <T size={11} color={c.warn}>{t('missingRates', { c: Object.keys(b.unconverted).join(', ') })}</T> : null}
            </Card>
          ))
        ) : (
          <Empty text={t('newBudget')} icon="target" />
        )}
      </Screen>
      <Fab onPress={() => router.push('/budget-form')} />
    </View>
  );
}
