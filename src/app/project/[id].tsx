import { router, Stack, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { getProject, listTransactions, projectStatus } from '../../core/engine';
import { useT } from '../../i18n';
import { useDbQuery } from '../../state/session';
import { Button, Card, Money, Progress, Row, Screen, SectionTitle, T } from '../../ui/components';
import { TxItem } from '../../ui/TxItem';
import { space, useColors } from '../../ui/theme';

export default function ProjectDetail() {
  const t = useT();
  const c = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useDbQuery(['project', id], async (db) => {
    const p = await getProject(db, id);
    return p ? { st: await projectStatus(db, p), pays: await listTransactions(db, { projectId: id }) } : null;
  });
  if (!q.data) return <Screen><T>…</T></Screen>;
  const { st, pays } = q.data;
  const p = st.project;
  return (
    <Screen>
      <Stack.Screen options={{ title: p.name }} />
      <Card>
        <T muted size={12}>{p.client ?? ''} · {t(`st_${p.status}`)} · {p.start_date}{p.end_date ? ` → ${p.end_date}` : ''}</T>
        <Progress ratio={st.ratio} color={c.income} />
        <Row style={{ justifyContent: 'space-between' }}>
          <View><T size={11} muted>{t('agreedAmount')}</T><Money minor={p.agreed_amount} currency={p.currency} size={13} /></View>
          <View><T size={11} muted>{t('received')}</T><Money minor={st.received} currency={p.currency} size={13} color={c.income} /></View>
          <View><T size={11} muted>{t('outstandingAmount')}</T><Money minor={st.outstanding} currency={p.currency} size={13} color={c.warn} /></View>
        </Row>
        {Object.keys(st.unconverted).length ? <T size={11} color={c.warn}>{t('missingRates', { c: Object.keys(st.unconverted).join(', ') })}</T> : null}
      </Card>
      <Row gap={space.sm} style={{ marginBottom: space.md }}>
        <Button title={t('recordPayment')} icon="download" onPress={() => router.push({ pathname: '/income-record', params: { projectId: id } })} />
        <Button title={t('edit')} icon="edit-2" variant="secondary" onPress={() => router.push({ pathname: '/project-form', params: { id } })} />
      </Row>
      <SectionTitle>{t('milestones')}</SectionTitle>
      <Card>
        {st.milestones.map((m) => (
          <View key={m.id} style={{ marginBottom: space.sm }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T weight="600">{m.name}</T>
                <T size={11} muted>{m.due_date ?? ''}</T>
              </View>
              <Money minor={m.amount} currency={p.currency} size={13} />
            </Row>
            <Progress ratio={m.received / m.amount} color={c.income} />
            {m.remaining > 0 ? (
              <Button title={t('recordPayment')} variant="ghost" onPress={() => router.push({ pathname: '/income-record', params: { milestoneId: m.id } })} />
            ) : null}
          </View>
        ))}
        {!st.milestones.length ? <T muted>—</T> : null}
      </Card>
      <SectionTitle>{t('payments')}</SectionTitle>
      <Card>{pays.map((tx) => <TxItem key={tx.id} tx={tx} catName={tx.note ?? p.name} />)}</Card>
    </Screen>
  );
}
