import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { listAllocationCategories, listTemplates } from '../core/engine';
import { toDecimalString } from '../core/money';
import { useLang, useT } from '../i18n';
import { useDbQuery } from '../state/session';
import { Card, Empty, Fab, Row, Screen, T } from '../ui/components';

export default function Templates() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const q = useDbQuery(['templates'], listTemplates);
  const cats = useDbQuery(['alloc-cats', 'all'], (db) => listAllocationCategories(db, true));
  const nm = (id: string) => {
    const c = cats.data?.find((x) => x.id === id);
    return c ? (lang === 'ar' ? c.name_ar ?? c.name : c.name) : '';
  };
  return (
    <View style={{ flex: 1 }}>
      <Screen>
        {q.data?.length ? q.data.map((tp) => (
          <Card key={tp.id} onPress={() => router.push({ pathname: '/template-form', params: { id: tp.id } })}>
            <Row style={{ justifyContent: 'space-between' }}>
              <T weight="700">{tp.name}</T>
              <T size={11} muted>{tp.source_kind === 'salary' ? t('forSalary') : tp.source_kind === 'freelance' ? t('forFreelance') : t('forAny')}{tp.is_default ? ' · ✓' : ''}</T>
            </Row>
            {tp.items.map((i) => (
              <T key={i.id} size={12} muted>• {nm(i.category_id)}: {i.mode === 'percent' ? `${i.value / 100}%` : `${toDecimalString(i.value, i.currency ?? 'USD')} ${i.currency}`}</T>
            ))}
          </Card>
        )) : <Empty text={t('newTemplate')} icon="sliders" />}
      </Screen>
      <Fab onPress={() => router.push('/template-form')} />
    </View>
  );
}
