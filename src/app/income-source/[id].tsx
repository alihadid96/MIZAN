import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';
import { deleteSalaryEntry, EMPLOYMENT_TYPES, getIncomeSource, listProjects, listTransactions, projectStatus, salaryHistory, setSalary, sourceSummary } from '../../core/engine';
import { parseAmount } from '../../core/money';
import { today } from '../../core/util';
import { useT } from '../../i18n';
import { confirm, showError } from '../../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../../state/session';
import { Button, Card, Field, ListItem, Money, Progress, Row, Screen, SectionTitle, T } from '../../ui/components';
import { TxItem } from '../../ui/TxItem';
import { space, useColors } from '../../ui/theme';

export default function SourceDetail() {
  const t = useT();
  const c = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const d = today();
  const q = useDbQuery(['source', id, d], async (db) => {
    const s = await getIncomeSource(db, id);
    if (!s) return null;
    const projects = await listProjects(db, id);
    return {
      summary: await sourceSummary(db, s, d),
      history: await salaryHistory(db, id),
      projects: await Promise.all(projects.map((p) => projectStatus(db, p))),
      payments: await listTransactions(db, { incomeSourceId: id, limit: 200 }),
    };
  });
  const [raise, setRaise] = useState('');
  const [raiseDate, setRaiseDate] = useState(d);
  const [showRaise, setShowRaise] = useState(false);
  if (!q.data) return <Screen><T>…</T></Screen>;
  const { summary: sm, history, projects, payments } = q.data;
  const s = sm.source;
  const isJob = EMPLOYMENT_TYPES.includes(s.type);

  return (
    <Screen>
      <Stack.Screen options={{ title: s.name }} />
      <Card>
        <T muted size={12}>{t(`src_${s.type}`)}{s.payer ? ` · ${s.payer}` : ''} · {t(`freq_${s.frequency}`)}</T>
        <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
          <View><T size={11} muted>{t('receivedThisMonth')}</T><Money minor={sm.thisMonth} currency={s.currency} color={c.income} weight="700" /></View>
          <View><T size={11} muted>{t('expectedThisMonth')}</T><Money minor={sm.expectedThisMonth} currency={s.currency} weight="400" /></View>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
          <View><T size={11} muted>{t('receivedThisYear')}</T><Money minor={sm.thisYear} currency={s.currency} size={13} /></View>
          <View><T size={11} muted>{t('received')} ({t('all')})</T><Money minor={sm.totalReceived} currency={s.currency} size={13} /></View>
        </Row>
        {sm.lastPaymentDate ? <T size={11} muted style={{ marginTop: 4 }}>{t('lastPayment')}: {sm.lastPaymentDate} · {sm.payments}</T> : null}
      </Card>
      <Row gap={space.sm} style={{ marginBottom: space.md, flexWrap: 'wrap' }}>
        <Button title={t('recordPayment')} icon="download" onPress={() => router.push({ pathname: '/income-record', params: { sourceId: id } })} />
        <Button title={t('edit')} icon="edit-2" variant="secondary" onPress={() => router.push({ pathname: '/income-source-form', params: { id } })} />
      </Row>

      {isJob ? (
        <>
          <SectionTitle action={t('newSalary')} onAction={() => setShowRaise(!showRaise)}>{t('salaryHistory')}</SectionTitle>
          <Card>
            {showRaise ? (
              <View>
                <Field label={`${t('amount')} (${s.currency})`} value={raise} onChangeText={setRaise} keyboardType="decimal-pad" />
                <Field label={t('effectiveFrom')} value={raiseDate} onChangeText={setRaiseDate} />
                <Button title={t('save')} onPress={async () => {
                  try { await setSalary(requireDb(), id, parseAmount(raise, s.currency), raiseDate); setShowRaise(false); setRaise(''); invalidateAll(); } catch (e) { showError(e); }
                }} />
              </View>
            ) : null}
            {history.map((h) => (
              <ListItem key={h.id} title={h.effective_from} subtitle={h.note ?? undefined} right={<Money minor={h.amount} currency={s.currency} size={13} />}
                onPress={() => confirm(t('delete'), h.effective_from, async () => { await deleteSalaryEntry(requireDb(), h.id); invalidateAll(); })} />
            ))}
          </Card>
        </>
      ) : (
        <>
          <SectionTitle action={t('newProject')} onAction={() => router.push({ pathname: '/project-form', params: { sourceId: id } })}>{t('projects')}</SectionTitle>
          <Card>
            {projects.length ? projects.map((p) => (
              <View key={p.project.id} style={{ marginBottom: space.sm }}>
                <ListItem
                  title={p.project.name}
                  subtitle={`${p.project.client ?? ''} · ${t(`st_${p.project.status}`)}`}
                  right={<Money minor={p.outstanding} currency={p.project.currency} size={13} color={p.outstanding ? c.warn : c.income} />}
                  onPress={() => router.push({ pathname: '/project/[id]', params: { id: p.project.id } })}
                />
                <Progress ratio={p.ratio} color={c.income} />
              </View>
            )) : <T muted>{t('newProject')}</T>}
          </Card>
        </>
      )}

      <SectionTitle>{t('payments')}</SectionTitle>
      <Card>{payments.map((tx) => <TxItem key={tx.id} tx={tx} catName={tx.note ?? s.name} />)}</Card>
    </Screen>
  );
}
