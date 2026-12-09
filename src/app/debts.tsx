import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { listDebts } from '../core/engine';
import { useT } from '../i18n';
import { useDbQuery } from '../state/session';
import { Card, Empty, Fab, ListItem, Money, Screen, ToggleRow } from '../ui/components';
import { useColors } from '../ui/theme';

export default function Debts() {
  const t = useT();
  const c = useColors();
  const [showClosed, setShowClosed] = useState(false);
  const q = useDbQuery(['debts', showClosed], (db) => listDebts(db, showClosed));
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <ToggleRow label={t('closed')} value={showClosed} onChange={setShowClosed} />
        <Card>
          {q.data?.length ? (
            q.data.map((d) => (
              <ListItem
                key={d.id}
                icon={d.direction === 'i_owe' ? 'arrow-up-right' : 'arrow-down-left'}
                color={d.direction === 'i_owe' ? c.expense : c.income}
                title={d.counterparty}
                subtitle={`${t(`dir_${d.direction}`)}${d.due_date ? ` · ${t('dueDate')}: ${d.due_date}` : ''}${d.closed ? ` · ${t('closed')}` : ''}`}
                right={<Money minor={d.outstanding} currency={d.currency} color={d.direction === 'i_owe' ? c.expense : c.income} />}
                onPress={() => router.push({ pathname: '/debt/[id]', params: { id: d.id } })}
              />
            ))
          ) : (
            <Empty text={t('newDebt')} icon="users" />
          )}
        </Card>
      </Screen>
      <Fab onPress={() => router.push('/debt-form')} />
    </View>
  );
}
