import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { getProject, listIncomeSources, listProjects, projectStatus, recordIncome, type IncomeSource, type Milestone } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { today } from '../core/util';
import { useLang, useT } from '../i18n';
import { catLabel, showError, useCategories, useSettings, useWallets } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Banner, Button, Field, Screen, Select } from '../ui/components';

/** Records an ACTUAL received payment, optionally linked to a source / project / milestone, then offers allocation. */
export default function IncomeRecord() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const params = useLocalSearchParams<{ sourceId?: string; projectId?: string; milestoneId?: string }>();
  const wallets = useWallets();
  const cats = useCategories('income');
  const sources = useDbQuery(['sources'], (db) => listIncomeSources(db, false));
  const [sourceId, setSourceId] = useState<string>(params.sourceId ?? '__none__');
  const [projectId, setProjectId] = useState<string>(params.projectId ?? '__none__');
  const [milestoneId, setMilestoneId] = useState<string>(params.milestoneId ?? '__none__');
  const [walletId, setWalletId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('__none__');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const projects = useDbQuery(['projects', sourceId], (db) => (sourceId === '__none__' ? Promise.resolve([]) : listProjects(db, sourceId)));
  const milestones = useDbQuery(['milestones', projectId], async (db): Promise<(Milestone & { remaining: number })[]> => {
    if (projectId === '__none__') return [];
    const p = await getProject(db, projectId);
    return p ? (await projectStatus(db, p)).milestones : [];
  });

  // Resolve links coming from a milestone / project.
  useEffect(() => {
    (async () => {
      const db = requireDb();
      if (params.milestoneId) {
        const m = await db.first<{ project_id: string; amount: number }>('SELECT project_id, amount FROM project_payments WHERE id=?', [params.milestoneId]);
        if (m) setProjectId(m.project_id);
      }
      const pid = params.projectId ?? (params.milestoneId ? (await db.first<{ project_id: string }>('SELECT project_id FROM project_payments WHERE id=?', [params.milestoneId]))?.project_id : null);
      if (pid) {
        const p = await getProject(db, pid);
        if (p) setSourceId(p.source_id);
      }
    })();
  }, [params.milestoneId, params.projectId]);

  const source: IncomeSource | undefined = sources.data?.find((x) => x.id === sourceId);
  useEffect(() => {
    if (source?.wallet_id) setWalletId(source.wallet_id);
    else if (!walletId && wallets.data?.length) setWalletId(wallets.data.find((w) => w.kind !== 'savings')?.id ?? wallets.data[0].id);
    if (source?.expected_amount && !amount && source.currency === wallets.data?.find((w) => w.id === (source.wallet_id ?? walletId))?.currency) {
      setAmount(toDecimalString(source.expected_amount, source.currency));
    }
  }, [source, wallets.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const m = milestones.data?.find((x) => x.id === milestoneId);
    const w = wallets.data?.find((x) => x.id === walletId);
    if (m && w) setAmount(toDecimalString(m.remaining, w.currency));
  }, [milestoneId, milestones.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const wallet = wallets.data?.find((w) => w.id === walletId);
  const save = async () => {
    setBusy(true);
    try {
      if (!wallet) throw new Error('wallet_not_found');
      const tx = await recordIncome(requireDb(), {
        walletId: wallet.id, amount: parseAmount(amount, wallet.currency), date, note,
        sourceId: sourceId === '__none__' ? null : sourceId, projectId: projectId === '__none__' ? null : projectId,
        milestoneId: milestoneId === '__none__' ? null : milestoneId, categoryId: categoryId === '__none__' ? null : categoryId,
        payer: source?.payer ?? null,
      });
      invalidateAll();
      if (s.smartAllocation) router.replace({ pathname: '/allocate', params: { incomeTxId: tx.id } });
      else router.back();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: t('recordPayment') }} />
      <Banner tone="info" text={t('expectedNotCash')} />
      <Select label={t('source')} value={sourceId} onChange={(v) => { setSourceId(v); setProjectId('__none__'); setMilestoneId('__none__'); }}
        options={[{ value: '__none__', label: t('none_source') }, ...(sources.data ?? []).map((x) => ({ value: x.id, label: x.name, subtitle: t(`src_${x.type}`) }))]} />
      {projects.data?.length ? (
        <Select label={t('projects')} value={projectId} onChange={(v) => { setProjectId(v); setMilestoneId('__none__'); }}
          options={[{ value: '__none__', label: t('none') }, ...projects.data.map((p) => ({ value: p.id, label: p.name }))]} />
      ) : null}
      {milestones.data?.length ? (
        <Select label={t('milestone')} value={milestoneId} onChange={setMilestoneId}
          options={[{ value: '__none__', label: t('none') }, ...milestones.data.map((m) => ({ value: m.id, label: m.name, subtitle: m.remaining ? m.due_date ?? undefined : t('paid') }))]} />
      ) : null}
      <Select label={t('wallet')} value={walletId} onChange={setWalletId} options={(wallets.data ?? []).map((w) => ({ value: w.id, label: `${w.name} · ${w.currency}` }))} />
      <Field label={`${t('amount')}${wallet ? ` (${wallet.currency})` : ''}`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" style={{ fontSize: 24, fontWeight: '700' }} />
      <Select label={t('category')} value={categoryId} onChange={setCategoryId} options={[{ value: '__none__', label: t('uncategorized') }, ...(cats.data ?? []).map((c) => ({ value: c.id, label: catLabel(c, lang) }))]} />
      <Field label={t('date')} value={date} onChangeText={setDate} />
      <Field label={`${t('note')} (${t('optional')})`} value={note} onChangeText={setNote} />
      <Button title={t('save')} onPress={save} loading={busy} icon="check" />
    </Screen>
  );
}
