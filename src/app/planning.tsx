import React, { useState } from 'react';
import { View } from 'react-native';
import { monthPlan, savePeriodTargets, type PlanItem } from '../core/engine';
import { parseAmount, toDecimalString } from '../core/money';
import { addMonths, today } from '../core/util';
import { useLang, useT } from '../i18n';
import { showError, useSettings } from '../state/queries';
import { invalidateAll, requireDb, useDbQuery } from '../state/session';
import { Banner, Button, Card, Field, Money, Row, Screen, SectionTitle, T } from '../ui/components';
import { space, useColors } from '../ui/theme';

const KIND: Record<PlanItem['kind'], string> = { salary: 'kindSalary', freelance: 'kindFreelance', other_income: 'kindOther', bill: 'kindBill', recurring_expense: 'kindRecurring', debt: 'kindDebt' };

export default function Planning() {
  const t = useT();
  const c = useColors();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const cur = s.baseCurrency;
  const [month, setMonth] = useState(today().slice(0, 7));
  const q = useDbQuery(['plan', month, cur], (db) => monthPlan(db, month, cur));
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ income: '', expense: '', savings: '', donation: '' });

  const startEdit = () => {
    const p = q.data?.period;
    const v = (x: number | null | undefined) => (x == null ? '' : toDecimalString(x, cur));
    setF({ income: v(p?.income_target), expense: v(p?.expense_target), savings: v(p?.savings_target), donation: v(p?.donation_target) });
    setEditing(true);
  };
  const saveTargets = async () => {
    try {
      const n = (x: string) => (x.trim() ? parseAmount(x, cur) : null);
      await savePeriodTargets(requireDb(), { month, currency: cur, incomeTarget: n(f.income), expenseTarget: n(f.expense), savingsTarget: n(f.savings), donationTarget: n(f.donation) });
      setEditing(false);
      invalidateAll();
    } catch (e) {
      showError(e);
    }
  };

  const Items = ({ items }: { items: PlanItem[] }) => (
    <View>
      {items.map((i, k) => (
        <Row key={k} style={{ justifyContent: 'space-between', paddingVertical: 4, opacity: i.done ? 0.5 : 1 }}>
          <View style={{ flex: 1 }}>
            <T size={13}>{i.done ? '✓ ' : ''}{i.name}</T>
            <T size={11} muted>{t(KIND[i.kind])}{i.date ? ` · ${i.date}` : ''}</T>
          </View>
          <Money minor={i.amount} currency={i.currency} size={13} />
        </Row>
      ))}
      {!items.length ? <T muted>—</T> : null}
    </View>
  );

  const p = q.data;
  const Cmp = ({ label, e, a, higherIsGood }: { label: string; e: number | null; a: number; higherIsGood: boolean }) => {
    const diff = e == null ? null : a - e;
    const good = diff == null ? null : higherIsGood ? diff >= 0 : diff <= 0;
    return (
      <Row style={{ paddingVertical: 6, borderBottomWidth: 0.5, borderColor: c.border }}>
        <T size={13} style={{ flex: 1.3 }}>{label}</T>
        <View style={{ flex: 1 }}>{e == null ? <T muted>—</T> : <Money minor={e} currency={cur} size={12} weight="400" />}</View>
        <View style={{ flex: 1 }}><Money minor={a} currency={cur} size={12} /></View>
        <View style={{ flex: 1 }}>{diff == null ? <T muted>—</T> : <Money minor={diff} currency={cur} size={12} color={good ? c.income : c.expense} />}</View>
      </Row>
    );
  };

  return (
    <Screen>
      <Row style={{ justifyContent: 'space-between', marginBottom: space.md }}>
        <Button title="‹" variant="secondary" onPress={() => setMonth(addMonths(`${month}-01`, lang === 'ar' ? 1 : -1).slice(0, 7))} />
        <T size={17} weight="700">{month}</T>
        <Button title="›" variant="secondary" onPress={() => setMonth(addMonths(`${month}-01`, lang === 'ar' ? -1 : 1).slice(0, 7))} />
      </Row>
      {p && !p.complete ? <Banner text={t('incomplete')} /> : null}
      {p ? (
        <>
          <SectionTitle>{t('planVsActual')}</SectionTitle>
          <Card>
            <Row style={{ paddingBottom: 4 }}>
              <T size={11} muted style={{ flex: 1.3 }}> </T>
              <T size={11} muted style={{ flex: 1 }}>{t('expected')}</T>
              <T size={11} muted style={{ flex: 1 }}>{t('actual')}</T>
              <T size={11} muted style={{ flex: 1 }}>{t('difference')}</T>
            </Row>
            <Cmp label={t('income')} e={p.comparison.income.expected} a={p.comparison.income.actual} higherIsGood />
            <Cmp label={t('expenses')} e={p.comparison.expenses.expected} a={p.comparison.expenses.actual} higherIsGood={false} />
            <Cmp label={t('savings')} e={p.comparison.savings.expected} a={p.comparison.savings.actual} higherIsGood />
            <Cmp label={t('donations')} e={p.comparison.donations.expected} a={p.comparison.donations.actual} higherIsGood />
            <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
              <T size={12} muted>{t('plannedNet')}</T>
              <Money minor={p.totals.plannedNet} currency={cur} size={13} sign="auto" />
            </Row>
          </Card>

          <SectionTitle action={t('editTargets')} onAction={startEdit}>{t('targets')}</SectionTitle>
          {editing ? (
            <Card>
              <Field label={t('savingsTarget')} value={f.savings} onChangeText={(v) => setF({ ...f, savings: v })} keyboardType="decimal-pad" />
              <Field label={t('donationTarget')} value={f.donation} onChangeText={(v) => setF({ ...f, donation: v })} keyboardType="decimal-pad" />
              <Field label={t('incomeTarget')} value={f.income} onChangeText={(v) => setF({ ...f, income: v })} keyboardType="decimal-pad" />
              <Field label={t('expenseTarget')} value={f.expense} onChangeText={(v) => setF({ ...f, expense: v })} keyboardType="decimal-pad" />
              <Button title={t('save')} onPress={saveTargets} />
            </Card>
          ) : null}

          <SectionTitle>{t('expectedIncome')}</SectionTitle>
          <Card><Items items={p.expectedIncome} /></Card>
          <SectionTitle>{t('expectedExpenses')}</SectionTitle>
          <Card><Items items={p.expectedExpenses} /></Card>
          <SectionTitle>{t('debtRepayments')}</SectionTitle>
          <Card><Items items={p.debtRepayments} /></Card>
          <Banner tone="info" text={t('expectedNotCash')} />
        </>
      ) : null}
    </Screen>
  );
}
