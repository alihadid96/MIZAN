import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { createCategory, deleteCategory, getCategory, updateCategory } from '../core/engine';
import { useLang, useT } from '../i18n';
import { catLabel, confirm, showError, useCategories } from '../state/queries';
import { invalidateAll, requireDb } from '../state/session';
import { Button, Chips, Field, Screen, Select, ToggleRow } from '../ui/components';
import { space } from '../ui/theme';

const COLORS = ['#E65100', '#6D4C41', '#F9A825', '#1565C0', '#C62828', '#4527A0', '#00838F', '#AD1457', '#2E7D32', '#546E7A'];

export default function CategoryForm() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const params = useLocalSearchParams<{ id?: string; type?: 'income' | 'expense' }>();
  const [type, setType] = useState<'income' | 'expense'>(params.type ?? 'expense');
  const [name, setName] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [parent, setParent] = useState('__none__');
  const [color, setColor] = useState(COLORS[0]);
  const [archived, setArchived] = useState(false);
  const [essential, setEssential] = useState(false);
  const [isDonation, setIsDonation] = useState(false);
  const cats = useCategories(type);

  useEffect(() => {
    if (!params.id) return;
    getCategory(requireDb(), params.id).then((c) => {
      if (!c) return;
      setType(c.type);
      setName(c.name);
      setNameAr(c.name_ar ?? '');
      setParent(c.parent_id ?? '__none__');
      setColor(c.color ?? COLORS[0]);
      setArchived(!!c.archived);
      setEssential(!!c.essential);
      setIsDonation(!!c.is_donation);
    });
  }, [params.id]);

  const save = async () => {
    try {
      const input = { name: name || nameAr, nameAr: nameAr || null, type, parentId: parent === '__none__' ? null : parent, color, essential, isDonation };
      if (params.id) await updateCategory(requireDb(), params.id, { ...input, archived });
      else await createCategory(requireDb(), input);
      invalidateAll();
      router.back();
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Screen>
      {!params.id ? <Chips value={type} onChange={setType} options={[{ value: 'expense', label: t('expenses') }, { value: 'income', label: t('income') }]} /> : null}
      <Field label={t('nameAr')} value={nameAr} onChangeText={setNameAr} />
      <Field label={`${t('name')} (English)`} value={name} onChangeText={setName} />
      <Select label={t('parent')} value={parent} onChange={setParent} options={[{ value: '__none__', label: t('none') }, ...(cats.data ?? []).filter((c) => c.id !== params.id && !c.parent_id).map((c) => ({ value: c.id, label: catLabel(c, lang) }))]} />
      <Chips value={color} onChange={setColor} options={COLORS.map((c) => ({ value: c, label: '●', color: c }))} />
      {type === 'expense' ? <ToggleRow label={t('essentialCategory')} value={essential} onChange={setEssential} /> : null}
      {type === 'expense' ? <ToggleRow label={t('donationCategory')} value={isDonation} onChange={setIsDonation} /> : null}
      {params.id ? <ToggleRow label={t('archive')} value={archived} onChange={setArchived} /> : null}
      <Button title={t('save')} onPress={save} icon="check" />
      {params.id ? <Button title={t('delete')} variant="ghost" style={{ marginTop: space.sm }} onPress={() => confirm(t('delete'), name, async () => { await deleteCategory(requireDb(), params.id!); invalidateAll(); router.back(); })} /> : null}
    </Screen>
  );
}
