import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, View } from 'react-native';
import type { TxRow } from '../core/engine';
import { useT } from '../i18n';
import { Money, Row, T } from './components';
import { space, useColors } from './theme';

const ICON: Record<string, React.ComponentProps<typeof Feather>['name']> = {
  income: 'arrow-down-left', expense: 'arrow-up-right', transfer: 'repeat', debt_in: 'log-in', debt_out: 'log-out', adjustment: 'sliders',
};

export function TxItem({ tx, catName }: { tx: TxRow; catName: string | null }) {
  const c = useColors();
  const t = useT();
  const color = tx.type === 'income' || tx.type === 'debt_in' ? c.income : tx.type === 'expense' || tx.type === 'debt_out' ? c.expense : tx.type === 'transfer' ? c.transfer : c.muted;
  const title = tx.type === 'transfer' ? `${tx.wallet_name} → ${tx.to_wallet_name}` : catName ?? t(`type_${tx.type}`);
  const sign = tx.type === 'income' || tx.type === 'debt_in' ? 'income' : tx.type === 'expense' || tx.type === 'debt_out' ? 'expense' : undefined;
  return (
    <Pressable
      onPress={() => tx.type !== 'adjustment' && !tx.debt_id && router.push({ pathname: '/tx', params: { id: tx.id } })}
      style={({ pressed }) => [{ paddingVertical: 10 }, pressed && { opacity: 0.7 }]}
    >
      <Row gap={space.md}>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: tx.category_color ?? c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Feather name={ICON[tx.type]} size={17} color={tx.category_color ? '#fff' : color} />
        </View>
        <View style={{ flex: 1 }}>
          <T weight="600" numberOfLines={1}>{title}</T>
          <T size={12} muted numberOfLines={1}>{tx.date} · {tx.type === 'transfer' ? t('transfer') : tx.wallet_name}{tx.note ? ` · ${tx.note}` : ''}</T>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Money minor={tx.type === 'adjustment' ? tx.amount : tx.amount} currency={tx.currency} sign={sign ?? (tx.type === 'adjustment' ? 'auto' : undefined)} color={tx.type === 'transfer' ? c.transfer : undefined} />
          {tx.type === 'transfer' && tx.to_currency && tx.to_currency !== tx.currency ? <Money minor={tx.to_amount ?? 0} currency={tx.to_currency} size={11} color={c.muted} /> : null}
        </View>
      </Row>
    </Pressable>
  );
}
