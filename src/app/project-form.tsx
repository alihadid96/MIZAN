import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { deleteProject, getProject, listIncomeSources, saveProject, type Project } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { today } from '../core/util';
import { useT } from '../i18n';
import { confirm, showError, useSettings } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Button, Card, Chips, Field, Row, Screen, Select, T } from '../ui/components';
import { space } from '../ui/theme';

export default function ProjectForm() {
  const t = useT();
  const s = useSettings();
  const params = useLocalSearchParams<{ id?: string; sourceId?: string }>();
  const sources = useDbQuery(['sources'], (db) => listIncomeSources(db, false));
  const [sourceId, setSourceId] = useState<string | null>(params.sourceId ?? null);
  const [name, setName] = useState('');
  const [client, setClient] = useState('');
  const [currency, setCurrency] = useState(s.baseCurrency);
  const [agreed, setAgreed] = useState('');
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState('');
  const [status, setStatus] = useState<Project['status']>('active');
  const [notes, setNotes] = useState('');
  const [ms, setMs] = useState<{ name: string; amount: string; due: string }[]>([]);

  useEffect(() => {
    if (!params.id) return;
    (async () => {
      const db = requireDb();
      const p = await getProject(db, params.id!);
      if (!p) return;
      setSourceId(p.source_id); setName(p.name); setClient(p.client ?? ''); setCurrency(p.currency);
      setAgreed(toDecimalString(p.agreed_amount, p.currency)); setStart(p.start_date); setEnd(p.end_date ?? ''); setStatus(p.status); setNotes(p.notes ?? '');
      const m = await db.all<{ name: string; amount: number; due_date: string | null }>('SELECT * FROM project_payments WHERE project_id=? ORDER BY sort_order', [p.id]);
      setMs(m.map((x) => ({ name: x.name, amount: toDecimalString(x.amount, p.currency), due: x.due_date ?? '' })));
    })();
  }, [params.id]);

  const save = async () => {
    try {
      if (!sourceId) throw new Error('income_source_not_found');
      await saveProject(requireDb(), {
        sourceId, name, client, currency, agreedAmount: parseAmount(agreed, currency), startDate: start, endDate: end || null, status, notes,
        milestones: ms.filter((m) => m.name && m.amount).map((m) => ({ name: m.name, amount: parseAmount(m.amount, currency), dueDate: m.due || null })),
      }, params.id);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: params.id ? t('edit') : t('newProject') }} />
      <Select label={t('source')} value={sourceId} onChange={setSourceId} options={(sources.data ?? []).map((x) => ({ value: x.id, label: x.name, subtitle: t(`src_${x.type}`) }))} />
      <Field label={t('projectName')} value={name} onChangeText={setName} />
      <Field label={t('client')} value={client} onChangeText={setClient} />
      <Chips label={t('currency')} value={currency} onChange={setCurrency} options={s.currencies.map((c) => ({ value: c, label: c }))} />
      <Field label={t('agreedAmount')} value={agreed} onChangeText={setAgreed} keyboardType="decimal-pad" />
      <Field label={t('startDate')} value={start} onChangeText={setStart} />
      <Field label={`${t('endDate')} (${t('optional')})`} value={end} onChangeText={setEnd} />
      <Chips label={t('status')} value={status} onChange={setStatus} options={(['active', 'on_hold', 'completed', 'cancelled'] as const).map((x) => ({ value: x, label: t(`st_${x}`) }))} />
      <Card>
        <T weight="700" style={{ marginBottom: space.sm }}>{t('milestones')}</T>
        {ms.map((m, i) => (
          <View key={i}>
            <Field label={`${t('milestone')} ${i + 1}`} value={m.name} onChangeText={(v) => setMs(ms.map((x, k) => (k === i ? { ...x, name: v } : x)))} />
            <Row>
              <View style={{ flex: 1 }}><Field placeholder={t('amount')} value={m.amount} keyboardType="decimal-pad" onChangeText={(v) => setMs(ms.map((x, k) => (k === i ? { ...x, amount: v } : x)))} /></View>
              <View style={{ flex: 1 }}><Field placeholder="YYYY-MM-DD" value={m.due} onChangeText={(v) => setMs(ms.map((x, k) => (k === i ? { ...x, due: v } : x)))} /></View>
            </Row>
          </View>
        ))}
        <Button title={t('addMilestone')} variant="ghost" icon="plus" onPress={() => setMs([...ms, { name: '', amount: '', due: '' }])} />
      </Card>
      <Field label={t('notes')} value={notes} onChangeText={setNotes} multiline />
      <Button title={t('save')} onPress={save} icon="check" />
      {params.id ? (
        <Button title={t('delete')} variant="ghost" style={{ marginTop: space.sm }} onPress={() => confirm(t('delete'), name, async () => {
          try { await deleteProject(requireDb(), params.id!); invalidateAll(); router.back(); } catch (e) { showError(e); }
        })} />
      ) : null}
    </Screen>
  );
}
