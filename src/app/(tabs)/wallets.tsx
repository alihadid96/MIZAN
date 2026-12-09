import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { addTo, type CurrencyTotals } from '../../core/money';
import { useT } from '../../i18n';
import { useWallets } from '../../state/queries';
import { Card, Empty, Fab, ListItem, Money, Screen, SectionTitle } from '../../ui/components';
import type { IconName } from '../../ui/components';

const KIND_ICON: Record<string, IconName> = { cash: 'dollar-sign', bank: 'briefcase', card: 'credit-card', savings: 'archive', ewallet: 'smartphone', other: 'box' };

export default function Wallets() {
  const t = useT();
  const q = useWallets(true);
  const active = (q.data ?? []).filter((w) => !w.archived);
  const archived = (q.data ?? []).filter((w) => w.archived);
  const totals: CurrencyTotals = {};
  for (const w of active) if (w.include_in_net_worth) addTo(totals, w.currency, w.balance);

  return (
    <View style={{ flex: 1 }}>
      <Screen>
        {Object.keys(totals).length ? (
          <Card>
            {Object.entries(totals).map(([cur, v]) => (
              <ListItem key={cur} title={cur} right={<Money minor={v} currency={cur} weight="700" />} />
            ))}
          </Card>
        ) : null}
        <Card>
          {active.length ? (
            active.map((w) => (
              <ListItem
                key={w.id}
                icon={KIND_ICON[w.kind]}
                color={w.color ?? undefined}
                title={w.name}
                subtitle={`${t(`kind_${w.kind}`)} · ${w.currency}`}
                right={<Money minor={w.balance} currency={w.currency} sign={w.balance < 0 ? 'auto' : undefined} />}
                onPress={() => router.push({ pathname: '/wallet/[id]', params: { id: w.id } })}
              />
            ))
          ) : (
            <Empty text={t('noWallets')} icon="credit-card" />
          )}
        </Card>
        {archived.length ? (
          <>
            <SectionTitle>{t('archived')}</SectionTitle>
            <Card>
              {archived.map((w) => (
                <ListItem key={w.id} icon={KIND_ICON[w.kind]} title={w.name} subtitle={w.currency} right={<Money minor={w.balance} currency={w.currency} />} onPress={() => router.push({ pathname: '/wallet/[id]', params: { id: w.id } })} />
              ))}
            </Card>
          </>
        ) : null}
      </Screen>
      <Fab onPress={() => router.push('/wallet-form')} />
    </View>
  );
}
