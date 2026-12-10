import React, { useState } from 'react';
import { View } from 'react-native';
import { addMonths, endOfMonth, startOfMonth, today } from '../core/util';
import { useT } from '../i18n';
import { Button, Chips, Field, Row, T } from './components';

export type Period = { mode: 'month' | 'year' | 'custom'; from: string; to: string };

export function currentMonth(): Period {
  const d = today();
  return { mode: 'month', from: startOfMonth(d), to: endOfMonth(d) };
}

/** Month / year / custom range selector with prev/next stepping. */
export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const t = useT();
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);
  const step = (dir: number) => {
    if (value.mode === 'month') {
      const f = addMonths(value.from, dir);
      onChange({ mode: 'month', from: f, to: endOfMonth(f) });
    } else if (value.mode === 'year') {
      const y = Number(value.from.slice(0, 4)) + dir;
      onChange({ mode: 'year', from: `${y}-01-01`, to: `${y}-12-31` });
    }
  };
  const label = value.mode === 'month' ? value.from.slice(0, 7) : value.mode === 'year' ? value.from.slice(0, 4) : `${value.from} → ${value.to}`;
  return (
    <View>
      <Chips
        value={value.mode}
        onChange={(m) => {
          const d = today();
          if (m === 'month') onChange({ mode: 'month', from: startOfMonth(d), to: endOfMonth(d) });
          else if (m === 'year') onChange({ mode: 'year', from: `${d.slice(0, 4)}-01-01`, to: `${d.slice(0, 4)}-12-31` });
          else onChange({ mode: 'custom', from, to });
        }}
        options={[{ value: 'month', label: t('period_month') }, { value: 'year', label: t('period_year') }, { value: 'custom', label: t('period_custom') }]}
      />
      {value.mode === 'custom' ? (
        <Row>
          <View style={{ flex: 1 }}><Field label={t('from')} value={from} onChangeText={setFrom} /></View>
          <View style={{ flex: 1 }}><Field label={t('to')} value={to} onChangeText={setTo} /></View>
          <Button title={t('apply')} variant="secondary" onPress={() => onChange({ mode: 'custom', from, to })} style={{ marginTop: 8 }} />
        </Row>
      ) : (
        <Row style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <Button title="‹" variant="secondary" onPress={() => step(-1)} />
          <T size={16} weight="700">{label}</T>
          <Button title="›" variant="secondary" onPress={() => step(1)} />
        </Row>
      )}
    </View>
  );
}
