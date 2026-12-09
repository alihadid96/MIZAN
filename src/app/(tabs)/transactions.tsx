import { router } from 'expo-router';
import React, { useState } from 'react';
import { FlatList, View } from 'react-native';
import { listTransactions, type TxType } from '../../core/engine';
import { addMonths, endOfMonth, startOfMonth, today } from '../../core/util';
import { useLang, useT } from '../../i18n';
import { catLabel, useWallets } from '../../state/queries';
import { useDbQuery } from '../../state/session';
import { Button, Chips, Empty, Fab, Field, Row, Select, T } from '../../ui/components';
import { TxItem } from '../../ui/TxItem';
import { space, useColors } from '../../ui/theme';

export default function Transactions() {
  const t = useT();
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const [month, setMonth] = useState(startOfMonth(today()));
  const [type, setType] = useState<'all' | TxType>('all');
  const [walletId, setWalletId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const wallets = useWallets(true);

  const q = useDbQuery(['tx', month, type, walletId, search], (db) =>
    listTransactions(db, {
      from: month, to: endOfMonth(month), types: type === 'all' ? undefined : [type], walletId: walletId === 'all' ? undefined : walletId,
      search: search || undefined, limit: 2000,
    }),
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        contentContainerStyle={{ padding: space.lg, paddingBottom: 100 }}
        data={q.data ?? []}
        keyExtractor={(x) => x.id}
        ListHeaderComponent={
          <View>
            <Row style={{ justifyContent: 'space-between', marginBottom: space.md }}>
              <Button title="‹" variant="secondary" onPress={() => setMonth(addMonths(month, lang === 'ar' ? 1 : -1))} />
              <T size={17} weight="700">{month.slice(0, 7)}</T>
              <Button title="›" variant="secondary" onPress={() => setMonth(addMonths(month, lang === 'ar' ? -1 : 1))} />
            </Row>
            <Field placeholder={t('search')} value={search} onChangeText={setSearch} />
            <Chips
              value={type}
              onChange={setType}
              options={[
                { value: 'all', label: t('filterAll') },
                { value: 'income', label: t('type_income') },
                { value: 'expense', label: t('type_expense') },
                { value: 'transfer', label: t('type_transfer') },
              ]}
            />
            <Select
              value={walletId}
              onChange={setWalletId}
              options={[{ value: 'all', label: t('all') }, ...(wallets.data ?? []).map((w) => ({ value: w.id, label: `${w.name} (${w.currency})` }))]}
            />
          </View>
        }
        ListEmptyComponent={<Empty text={t('noTransactions')} />}
        renderItem={({ item }) => (
          <View style={{ backgroundColor: c.card, paddingHorizontal: space.md, borderRadius: 12, marginBottom: 6 }}>
            <TxItem tx={item} catName={item.category_name ? catLabel({ name: item.category_name, name_ar: item.category_name_ar }, lang) : null} />
          </View>
        )}
      />
      <Fab onPress={() => router.push('/tx')} />
    </View>
  );
}
