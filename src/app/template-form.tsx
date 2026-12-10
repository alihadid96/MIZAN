import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { deleteTemplate, listAllocationCategories, listIncomeSources, listTemplates, saveTemplate } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { useLang, useT } from '../i18n';
import { confirm, showError, useSettings } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Button, Card, Chips, Field, Row, Screen, Select, T, ToggleRow } from '../ui/components';
import { space, useColors } from '../ui/theme';

type Item = { categoryId: string; mode: 'percent' | 'fixed'; value: string; currency: string };

export default function TemplateForm() {
  const t = useT();
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const cats = useDbQuery(['alloc-cats'], (db) => listAllocationCategories(db));
  const sources = useDbQuery(['sources'], (db) => listIncomeSources(db, false));
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'salary' | 'freelance' | 'any'>('any');
  const [sourceId, setSourceId] = useState('__none__');
  const [isDefault, setIsDefault] = useState(false);
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    if (!id) return;
    listTemplates(requireDb()).then((all) => {
      const tp = all.find((x) => x.id === id);
      if (!tp) return;
      setName(tp.name); setKind(tp.source_kind ?? 'any'); setSourceId(tp.source_id ?? '__none__'); setIsDefault(!!tp.is_default);
      setItems(tp.items.map((i) => ({ categoryId: i.category_id, mode: i.mode, value: i.mode === 'percent' ? String(i.value / 100) : toDecimalString(i.value, i.currency ?? s.baseCurrency), currency: i.currency ?? s.baseCurrency })));
    });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const pct = items.filter((i) => i.mode === 'percent').reduce((a, i) => a + (Number(i.value) || 0), 0);
  const save = async () => {
    try {
      await saveTemplate(requireDb(), {
        name, sourceKind: kind, sourceId: sourceId === '__none__' ? null : sourceId, isDefault,
        items: items.filter((i) => i.categoryId && i.value).map((i) => ({
          categoryId: i.categoryId, mode: i.mode,
          value: i.mode === 'percent' ? Math.round(Number(i.value) * 100) : parseAmount(i.value, i.currency),
          currency: i.mode === 'fixed' ? i.currency : null,
        })),
      }, id);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  const catOpts = (cats.data ?? []).map((x) => ({ value: x.id, label: lang === 'ar' ? x.name_ar ?? x.name : x.name }));
  return (
    <Screen>
      <Stack.Screen options={{ title: id ? t('edit') : t('newTemplate') }} />
      <Field label={t('name')} value={name} onChangeText={setName} />
      <Chips value={kind} onChange={setKind} options={[{ value: 'salary', label: t('forSalary') }, { value: 'freelance', label: t('forFreelance') }, { value: 'any', label: t('forAny') }]} />
      <Select label={`${t('source')} (${t('optional')})`} value={sourceId} onChange={setSourceId} options={[{ value: '__none__', label: t('none') }, ...(sources.data ?? []).map((x) => ({ value: x.id, label: x.name }))]} />
      <ToggleRow label={t('defaultTemplate')} value={isDefault} onChange={setIsDefault} />
      <Card>
        {items.map((it, i) => (
          <View key={i} style={{ marginBottom: space.sm }}>
            <Select value={it.categoryId || null} onChange={(v) => setItems(items.map((x, k) => (k === i ? { ...x, categoryId: v } : x)))} options={catOpts} placeholder={t('allocationCategories')} />
            <Row>
              <Chips value={it.mode} onChange={(v) => setItems(items.map((x, k) => (k === i ? { ...x, mode: v } : x)))} options={[{ value: 'percent', label: '%' }, { value: 'fixed', label: t('fixed') }]} />
              <View style={{ flex: 1 }}>
                <Field value={it.value} keyboardType="decimal-pad" placeholder={it.mode === 'percent' ? '20' : '100'} onChangeText={(v) => setItems(items.map((x, k) => (k === i ? { ...x, value: v } : x)))} />
              </View>
            </Row>
            {it.mode === 'fixed' ? <Chips value={it.currency} onChange={(v) => setItems(items.map((x, k) => (k === i ? { ...x, currency: v } : x)))} options={s.currencies.map((x) => ({ value: x, label: x }))} /> : null}
            <Button title={t('delete')} variant="ghost" onPress={() => setItems(items.filter((_, k) => k !== i))} />
          </View>
        ))}
        <Button title={t('add')} icon="plus" variant="ghost" onPress={() => setItems([...items, { categoryId: '', mode: 'percent', value: '', currency: s.baseCurrency }])} />
        <T size={12} color={pct > 100 ? c.expense : c.muted}>{pct}% · {t('unallocated')}: {Math.max(0, 100 - pct)}%</T>
      </Card>
      <Button title={t('save')} onPress={save} icon="check" disabled={pct > 100} />
      {id ? <Button title={t('delete')} variant="ghost" style={{ marginTop: space.sm }} onPress={() => confirm(t('delete'), name, async () => { await deleteTemplate(requireDb(), id); invalidateAll(); router.back(); })} /> : null}
    </Screen>
  );
}
