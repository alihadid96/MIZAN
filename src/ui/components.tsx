import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput,
  View, type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatMoney } from '../core/money';
import { useLang, useT } from '../i18n';
import { radius, space, useColors } from './theme';

export type IconName = React.ComponentProps<typeof Feather>['name'];

export function Screen({ children, scroll = true, padded = true }: { children: React.ReactNode; scroll?: boolean; padded?: boolean }) {
  const c = useColors();
  const body = scroll ? (
    <ScrollView contentContainerStyle={[padded && { padding: space.lg, paddingBottom: 96 }]} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  ) : (
    <View style={[{ flex: 1 }, padded && { padding: space.lg }]}>{children}</View>
  );
  return (
    <SafeAreaView edges={['left', 'right']} style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {body}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const c = useColors();
  const s = [{ backgroundColor: c.card, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }, style];
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => [s, pressed && { opacity: 0.85 }]}>
      {children}
    </Pressable>
  ) : (
    <View style={s}>{children}</View>
  );
}

export function T({ children, size = 15, weight, color, muted, center, style, numberOfLines }: {
  children: React.ReactNode; size?: number; weight?: '400' | '500' | '600' | '700' | '800'; color?: string; muted?: boolean; center?: boolean;
  style?: object; numberOfLines?: number;
}) {
  const c = useColors();
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[{ fontSize: size, color: color ?? (muted ? c.muted : c.text), fontWeight: weight, textAlign: center ? 'center' : undefined, writingDirection: undefined }, style]}
    >
      {children}
    </Text>
  );
}

export function Row({ children, style, gap = space.sm }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function Button({ title, onPress, variant = 'primary', icon, disabled, loading, style }: {
  title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; icon?: IconName; disabled?: boolean; loading?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const bg = variant === 'primary' ? c.primary : variant === 'danger' ? c.danger : variant === 'secondary' ? c.primarySoft : 'transparent';
  const fg = variant === 'primary' ? c.primaryText : variant === 'danger' ? '#fff' : c.primary;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        { backgroundColor: bg, borderRadius: radius.md, paddingVertical: 13, paddingHorizontal: space.lg, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.8 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Feather name={icon} size={18} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: '700', fontSize: 15 }}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, error, hint, ...props }: TextInputProps & { label?: string; error?: string | null; hint?: string }) {
  const c = useColors();
  return (
    <View style={{ marginBottom: space.md }}>
      {label ? <T size={13} muted style={{ marginBottom: 6 }}>{label}</T> : null}
      <TextInput
        placeholderTextColor={c.muted}
        {...props}
        style={[
          { backgroundColor: c.input, color: c.text, borderRadius: radius.md, borderWidth: 1, borderColor: error ? c.danger : c.border, paddingHorizontal: space.md, paddingVertical: 12, fontSize: 16, textAlign: props.multiline ? 'auto' : undefined },
          props.style,
        ]}
      />
      {error ? <T size={12} color={c.danger} style={{ marginTop: 4 }}>{error}</T> : hint ? <T size={12} muted style={{ marginTop: 4 }}>{hint}</T> : null}
    </View>
  );
}

export function Chips<V extends string>({ options, value, onChange, label }: {
  options: { value: V; label: string; color?: string }[]; value: V | null; onChange: (v: V) => void; label?: string;
}) {
  const c = useColors();
  return (
    <View style={{ marginBottom: space.md }}>
      {label ? <T size={13} muted style={{ marginBottom: 6 }}>{label}</T> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o) => {
          const sel = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={() => onChange(o.value)}
              style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: sel ? (o.color ?? c.primary) : c.input, borderWidth: 1, borderColor: sel ? (o.color ?? c.primary) : c.border }}
            >
              <Text style={{ color: sel ? (c.dark && !o.color ? c.primaryText : '#fff') : c.text, fontWeight: sel ? '700' : '500' }}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ToggleRow({ label, value, onChange, hint, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  const c = useColors();
  return (
    <View style={{ paddingVertical: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T style={{ flex: 1 }}>{label}</T>
        <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: c.primary }} />
      </Row>
      {hint ? <T size={12} muted style={{ marginTop: 4 }}>{hint}</T> : null}
    </View>
  );
}

export function ListItem({ icon, title, subtitle, right, onPress, color }: { icon?: IconName; title: string; subtitle?: string; right?: React.ReactNode; onPress?: () => void; color?: string }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [{ paddingVertical: 12 }, pressed && { opacity: 0.7 }]}>
      <Row gap={space.md}>
        {icon ? (
          <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
            <Feather name={icon} size={18} color={color ?? c.primary} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <T weight="600" numberOfLines={1}>{title}</T>
          {subtitle ? <T size={12} muted numberOfLines={2}>{subtitle}</T> : null}
        </View>
        {right}
        {onPress && !right ? <Feather name={useLang.getState().lang === 'ar' ? 'chevron-left' : 'chevron-right'} size={18} color={c.muted} /> : null}
      </Row>
    </Pressable>
  );
}

export function Money({ minor, currency, size = 15, weight = '600', sign, color }: { minor: number; currency: string; size?: number; weight?: '400' | '600' | '700' | '800'; sign?: 'income' | 'expense' | 'auto'; color?: string }) {
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const col = color ?? (sign === 'income' ? c.income : sign === 'expense' ? c.expense : sign === 'auto' ? (minor < 0 ? c.expense : c.income) : c.text);
  return (
    <Text style={{ fontSize: size, fontWeight: weight, color: col, writingDirection: 'ltr' }}>
      {sign === 'income' ? '+' : sign === 'expense' ? '−' : ''}
      {formatMoney(sign === 'expense' ? Math.abs(minor) : minor, currency, lang)}
    </Text>
  );
}

export function Progress({ ratio, color }: { ratio: number; color?: string }) {
  const c = useColors();
  const r = Math.max(0, Math.min(1, ratio));
  return (
    <View style={{ height: 8, backgroundColor: c.border, borderRadius: 4, overflow: 'hidden', marginVertical: 6 }}>
      <View style={{ width: `${r * 100}%`, height: '100%', backgroundColor: color ?? (ratio > 1 ? c.expense : ratio > 0.85 ? c.warn : c.primary) }} />
    </View>
  );
}

export function SectionTitle({ children, action, onAction }: { children: React.ReactNode; action?: string; onAction?: () => void }) {
  const c = useColors();
  return (
    <Row style={{ justifyContent: 'space-between', marginTop: space.md, marginBottom: space.sm }}>
      <T size={17} weight="700">{children}</T>
      {action ? (
        <Pressable onPress={onAction} hitSlop={8}>
          <T color={c.primary} weight="600">{action}</T>
        </Pressable>
      ) : null}
    </Row>
  );
}

export function Empty({ text, icon = 'inbox' }: { text: string; icon?: IconName }) {
  const c = useColors();
  return (
    <View style={{ alignItems: 'center', padding: space.xl }}>
      <Feather name={icon} size={36} color={c.muted} />
      <T muted center style={{ marginTop: 8 }}>{text}</T>
    </View>
  );
}

export function Banner({ text, tone = 'warn', action, onAction }: { text: string; tone?: 'warn' | 'info'; action?: string; onAction?: () => void }) {
  const c = useColors();
  return (
    <View style={{ backgroundColor: tone === 'warn' ? c.warnSoft : c.primarySoft, borderRadius: radius.md, padding: space.md, marginBottom: space.md }}>
      <T size={13} color={tone === 'warn' ? c.warn : c.primary}>{text}</T>
      {action ? (
        <Pressable onPress={onAction} style={{ marginTop: 6 }}>
          <T size={13} weight="700" color={c.primary}>{action}</T>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Simple picker in a bottom sheet modal. */
export function Select<V extends string>({ label, value, options, onChange, placeholder }: {
  label?: string; value: V | null; options: { value: V; label: string; subtitle?: string }[]; onChange: (v: V) => void; placeholder?: string;
}) {
  const c = useColors();
  const t = useT();
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View style={{ marginBottom: space.md }}>
      {label ? <T size={13} muted style={{ marginBottom: 6 }}>{label}</T> : null}
      <Pressable onPress={() => setOpen(true)} style={{ backgroundColor: c.input, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, paddingHorizontal: space.md, paddingVertical: 13 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <T color={current ? c.text : c.muted}>{current?.label ?? placeholder ?? '—'}</T>
          <Feather name="chevron-down" size={18} color={c.muted} />
        </Row>
      </Pressable>
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: '#0008' }} onPress={() => setOpen(false)} />
        <View style={{ backgroundColor: c.card, maxHeight: '70%', borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg }}>
          {label ? <T weight="700" size={17} style={{ marginBottom: space.sm }}>{label}</T> : null}
          <ScrollView>
            {options.map((o) => (
              <Pressable key={o.value} onPress={() => { onChange(o.value); setOpen(false); }} style={{ paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <T weight={o.value === value ? '700' : '400'}>{o.label}</T>
                    {o.subtitle ? <T size={12} muted>{o.subtitle}</T> : null}
                  </View>
                  {o.value === value ? <Feather name="check" size={18} color={c.primary} /> : null}
                </Row>
              </Pressable>
            ))}
          </ScrollView>
          <Button title={t('close')} variant="ghost" onPress={() => setOpen(false)} />
        </View>
      </Modal>
    </View>
  );
}

export function Loading() {
  const c = useColors();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg }}>
      <ActivityIndicator color={c.primary} size="large" />
    </View>
  );
}

export function Fab({ onPress, icon = 'plus' }: { onPress: () => void; icon?: IconName }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        position: 'absolute', bottom: 24, end: 24, width: 58, height: 58, borderRadius: 29, backgroundColor: c.primary,
        alignItems: 'center', justifyContent: 'center', elevation: 6, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <Feather name={icon} size={26} color={c.primaryText} />
    </Pressable>
  );
}
