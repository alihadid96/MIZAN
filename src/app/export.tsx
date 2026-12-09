import React, { useState } from 'react';
import { Alert, Platform } from 'react-native';
import { addMonths, endOfMonth, startOfMonth, today } from '../core/util';
import { errorMessage, useLang, useT } from '../i18n';
import { exportData, type ExportFormat } from '../platform/exportService';
import { requireDb } from '../state/session';
import { Banner, Button, Card, Chips, Field, Screen } from '../ui/components';
import { space } from '../ui/theme';

export default function ExportScreen() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const [from, setFrom] = useState(startOfMonth(today()));
  const [to, setTo] = useState(endOfMonth(today()));
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [busy, setBusy] = useState(false);

  const run = async (dest: 'share' | 'folder') => {
    setBusy(true);
    try {
      await exportData(requireDb(), format, lang, from, to, dest);
    } catch (e) {
      Alert.alert(t('error'), errorMessage(lang, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Banner text={t('exportWarning')} />
      <Card>
        <Chips value={format} onChange={setFormat} options={[{ value: 'pdf', label: t('exportPdf') }, { value: 'xlsx', label: t('exportXlsx') }, { value: 'csv', label: t('exportCsv') }]} />
        <Chips
          value="custom"
          onChange={(v) => {
            const d = today();
            if (v === 'this') { setFrom(startOfMonth(d)); setTo(endOfMonth(d)); }
            if (v === 'last') { const p = addMonths(startOfMonth(d), -1); setFrom(p); setTo(endOfMonth(p)); }
            if (v === 'year') { setFrom(`${d.slice(0, 4)}-01-01`); setTo(`${d.slice(0, 4)}-12-31`); }
            if (v === 'all') { setFrom('1900-01-01'); setTo('2999-12-31'); }
          }}
          options={[
            { value: 'this', label: t('thisMonth') },
            { value: 'last', label: lang === 'ar' ? 'الشهر الماضي' : 'Last month' },
            { value: 'year', label: lang === 'ar' ? 'هذه السنة' : 'This year' },
            { value: 'all', label: t('all') },
          ]}
        />
        <Field label={t('from')} value={from} onChangeText={setFrom} />
        <Field label={t('to')} value={to} onChangeText={setTo} />
        <Button title={t('shareBackup')} icon="share-2" loading={busy} onPress={() => run('share')} />
        {Platform.OS === 'android' ? <Button title={t('saveTo')} icon="folder" variant="secondary" style={{ marginTop: space.sm }} onPress={() => run('folder')} /> : null}
      </Card>
    </Screen>
  );
}
