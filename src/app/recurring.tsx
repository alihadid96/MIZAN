import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { listRules } from '../core/engine';
import { useT } from '../i18n';
import { useWallets } from '../state/queries';
import { useDbQuery } from '../state/session';
import { Card, Empty, Fab, ListItem, Money, Screen } from '../ui/components';
import { useColors } from '../ui/theme';

export default function Recurring() {
  const t = useT();
  const c = useColors();
  const q = useDbQuery(['rules'], listRules);
  const wallets = useWallets(true);
  const cur = (id: string) => wallets.data?.find((w) => w.id === id)?.currency ?? '';
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Card>
          {q.data?.length ? (
            q.data.map((r) => (
              <ListItem
                key={r.id}
                icon={r.type === 'income' ? 'arrow-down-left' : r.type === 'expense' ? 'arrow-up-right' : 'repeat'}
                color={r.type === 'income' ? c.income : r.type === 'expense' ? c.expense : c.transfer}
                title={r.note || t(`type_${r.type}`)}
                subtitle={`${t('every')} ${r.interval > 1 ? r.interval + ' ' : ''}${t(`freq_${r.frequency}`)} · ${t('nextDate')}: ${r.next_date}${r.active ? '' : ` · ${t('paused')}`}`}
                right={<Money minor={r.amount} currency={cur(r.wallet_id)} size={13} />}
                onPress={() => router.push({ pathname: '/rule-form', params: { id: r.id } })}
              />
            ))
          ) : (
            <Empty text={t('newRule')} icon="refresh-cw" />
          )}
        </Card>
      </Screen>
      <Fab onPress={() => router.push('/rule-form')} />
    </View>
  );
}
