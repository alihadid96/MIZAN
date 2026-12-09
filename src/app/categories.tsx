import { router } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useLang, useT } from '../i18n';
import { catLabel } from '../state/queries';
import { useDbQuery } from '../state/session';
import { listCategories } from '../core/engine';
import { Card, Chips, Fab, ListItem, Screen } from '../ui/components';

export default function Categories() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const [type, setType] = useState<'expense' | 'income'>('expense');
  const q = useDbQuery(['categories', type, 'withArchived'], (db) => listCategories(db, type, true));
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        <Chips value={type} onChange={setType} options={[{ value: 'expense', label: t('expenses') }, { value: 'income', label: t('income') }]} />
        <Card>
          {(q.data ?? []).map((c) => (
            <ListItem
              key={c.id}
              icon="tag"
              color={c.color ?? undefined}
              title={catLabel(c, lang) + (c.parent_id ? '  ↳' : '')}
              subtitle={c.archived ? t('archived') : undefined}
              onPress={() => router.push({ pathname: '/category-form', params: { id: c.id } })}
            />
          ))}
        </Card>
      </Screen>
      <Fab onPress={() => router.push({ pathname: '/category-form', params: { type } })} />
    </View>
  );
}
