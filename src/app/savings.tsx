import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { listGoals } from '../core/engine';
import { formatMoney } from '../core/money';
import { today } from '../core/util';
import { useLang, useT } from '../i18n';
import { useDbQuery } from '../state/session';
import { Button, Card, Empty, Fab, Money, Progress, Row, Screen, T } from '../ui/components';
import { space } from '../ui/theme';

export default function Savings() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const q = useDbQuery(['goals', today()], (db) => listGoals(db, today()));
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        {q.data?.length ? (
          q.data.map((g) => (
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
          ))
        ) : (
          <Empty text={t('newGoal')} icon="archive" />
        )}
      </Screen>
      <Fab onPress={() => router.push('/goal-form')} />
    </View>
  );
}
