import React from 'react';
import { View } from 'react-native';
import Svg, { Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { useColors } from './theme';

/** Paired income/expense bars per month. Values in minor units. */
export function IncomeExpenseBars({ data, width, height = 180 }: { data: { label: string; income: number; expense: number }[]; width: number; height?: number }) {
  const c = useColors();
  const max = Math.max(1, ...data.flatMap((d) => [d.income, d.expense]));
  const pad = 20;
  const slot = (width - pad) / Math.max(1, data.length);
  const bw = Math.max(4, Math.min(16, slot / 3));
  const h = height - 24;
  return (
    <Svg width={width} height={height}>
      <Line x1={pad / 2} x2={width} y1={h} y2={h} stroke={c.border} strokeWidth={1} />
      {data.map((d, i) => {
        const x = pad / 2 + i * slot + slot / 2;
        const hi = (d.income / max) * (h - 8);
        const he = (d.expense / max) * (h - 8);
        return (
          <React.Fragment key={d.label}>
            <Rect x={x - bw - 1} y={h - hi} width={bw} height={hi} rx={3} fill={c.income} />
            <Rect x={x + 1} y={h - he} width={bw} height={he} rx={3} fill={c.expense} />
            <SvgText x={x} y={height - 6} fontSize={10} fill={c.muted} textAnchor="middle">{d.label}</SvgText>
          </React.Fragment>
        );
      })}
    </Svg>
  );
}

export function LineChart({ values, width, height = 140, color }: { values: number[]; width: number; height?: number; color?: string }) {
  const c = useColors();
  if (values.length < 2) return <View style={{ height }} />;
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 1);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * (width - 4) + 2},${height - 4 - ((v - min) / span) * (height - 8)}`).join(' ');
  const zeroY = height - 4 - ((0 - min) / span) * (height - 8);
  return (
    <Svg width={width} height={height}>
      {min < 0 ? <Line x1={0} x2={width} y1={zeroY} y2={zeroY} stroke={c.expense} strokeDasharray="4 4" strokeWidth={1} /> : null}
      <Polyline points={pts} fill="none" stroke={color ?? c.primary} strokeWidth={2.5} />
    </Svg>
  );
}

/** Horizontal share bars for category breakdown. */
export function ShareBars({ items, width }: { items: { label: string; value: number; color?: string | null }[]; width: number }) {
  const c = useColors();
  const total = items.reduce((s, i) => s + Math.max(0, i.value), 0) || 1;
  const rowH = 22;
  return (
    <Svg width={width} height={items.length * rowH}>
      {items.map((it, i) => (
        <Rect key={i} x={0} y={i * rowH + 6} height={10} rx={5} width={Math.max(4, (it.value / total) * width)} fill={it.color ?? c.primary} />
      ))}
    </Svg>
  );
}

/** Single-series vertical bars (e.g. donations per month). */
export function SimpleBars({ data, width, height = 140, color }: { data: { label: string; value: number }[]; width: number; height?: number; color?: string }) {
  const c = useColors();
  const max = Math.max(1, ...data.map((d) => d.value));
  const slot = width / Math.max(1, data.length);
  const bw = Math.max(4, Math.min(18, slot * 0.6));
  const h = height - 20;
  return (
    <Svg width={width} height={height}>
      {data.map((d, i) => {
        const x = i * slot + slot / 2;
        const bh = (Math.max(0, d.value) / max) * (h - 6);
        return (
          <React.Fragment key={d.label + i}>
            <Rect x={x - bw / 2} y={h - bh} width={bw} height={bh} rx={3} fill={color ?? c.primary} />
            <SvgText x={x} y={height - 4} fontSize={9} fill={c.muted} textAnchor="middle">{d.label}</SvgText>
          </React.Fragment>
        );
      })}
    </Svg>
  );
}
