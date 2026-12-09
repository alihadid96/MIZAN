import React, { useState } from 'react';
import { Alert } from 'react-native';
import { deleteRate, listRates, setRate } from '../core/engine';
import { today } from '../core/util';
import { errorMessage, useLang, useT } from '../i18n';
import { updateRatesOnline } from '../platform/onlineRates';
import { confirm, showError, useSettings } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery, useSession } from '../state/session';
import { Banner, Button, Card, Chips, Field, ListItem, Screen, SectionTitle, T, ToggleRow } from '../ui/components';
import { space } from '../ui/theme';

export default function Rates() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const q = useDbQuery(['rates'], listRates);
  const others = s.currencies.filter((c) => c !== s.baseCurrency);
  const [base, setBase] = useState(others[0] ?? 'USD');
  const [quote, setQuote] = useState(s.baseCurrency);
  const [rate, setRateText] = useState('');
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);

  const add = async () => {
    try {
      await setRate(requireDb(), base, quote, rate, date);
      setRateText('');
      invalidateAll();
    } catch (e) {
      showError(e);
    }
  };

  return (
    <Screen>
      <Banner tone="info" text={t('ratesHint')} />
      <Card>
        <T weight="700" style={{ marginBottom: space.sm }}>{t('newRate')}</T>
        <Chips label="1 ×" value={base} onChange={setBase} options={s.currencies.map((c) => ({ value: c, label: c }))} />
        <Chips label="=" value={quote} onChange={setQuote} options={s.currencies.filter((c) => c !== base).map((c) => ({ value: c, label: c }))} />
        <Field label={t('rateLabel', { a: base, b: quote })} value={rate} onChangeText={setRateText} keyboardType="decimal-pad" />
        <Field label={t('date')} value={date} onChangeText={setDate} />
        <Button title={t('save')} onPress={add} icon="check" />
      </Card>

      <SectionTitle>{t('rates')}</SectionTitle>
      <Card>
        {(q.data ?? []).map((r) => (
          <ListItem
            key={r.id}
            icon={r.source === 'online' ? 'globe' : 'edit-3'}
            title={`1 ${r.base} = ${r.rate} ${r.quote}`}
            subtitle={r.date}
            onPress={() => confirm(t('delete'), `1 ${r.base} = ${r.rate} ${r.quote}`, async () => { await deleteRate(requireDb(), r.id); invalidateAll(); })}
          />
        ))}
      </Card>

      <SectionTitle>{t('onlineRates')}</SectionTitle>
      <Card>
        <ToggleRow label={t('onlineRates')} value={s.onlineRatesEnabled} onChange={(v) => useSession.getState().setSettings({ onlineRatesEnabled: v })} hint={t('onlineRatesHint')} />
        {s.onlineRatesEnabled ? (
          <Button
            title={t('updateNow')}
            icon="download-cloud"
            variant="secondary"
            loading={busy}
            onPress={async () => {
              setBusy(true);
              try {
                const n = await updateRatesOnline(requireDb());
                invalidateAll();
                Alert.alert(t('rates'), t('updated', { n }));
              } catch (e) {
                Alert.alert(t('error'), errorMessage(lang, e) === t('unknown_error') ? t('networkError') : errorMessage(lang, e));
              } finally {
                setBusy(false);
              }
            }}
          />
        ) : null}
      </Card>
    </Screen>
  );
}
