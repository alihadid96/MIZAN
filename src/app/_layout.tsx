import { QueryClientProvider } from '@tanstack/react-query';
import { reloadAppAsync } from 'expo';
import * as Crypto from 'expo-crypto';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Text, View, type AppStateStatus } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { processDueRules } from '../core/engine';
import { setRandomSource, today } from '../core/util';
import { applyDirection, useLang, useT } from '../i18n';
import * as auth from '../platform/auth';
import { runScheduledBackupIfDue } from '../platform/backupService';
import { clearExportCache } from '../platform/files';
import { getUiPrefs } from '../platform/keystore';
import { LockScreen, ResetSecretScreen, SetupFlow } from '../screens/security';
import { invalidateAll, queryClient, useSession } from '../state/session';
import { Loading } from '../ui/components';
import { useColors, useThemePref } from '../ui/theme';

setRandomSource((n) => Crypto.getRandomBytes(n));

function useBoot() {
  useEffect(() => {
    (async () => {
      const prefs = await getUiPrefs();
      useLang.getState().setLang(prefs.language);
      useThemePref.getState().setPref(prefs.theme);
      if (applyDirection(prefs.language)) {
        await reloadAppAsync();
        return;
      }
      clearExportCache();
      useSession.getState().setStatus((await auth.isSetUp()) ? 'locked' : 'setup');
    })();
  }, []);
}

/** Locks on background (after the configured grace period) and hides content in the app switcher. */
function useAutoLock() {
  const status = useSession((s) => s.status);
  const timeout = useSession((s) => s.settings?.lockTimeoutSec ?? 0);
  const backgroundedAt = useRef<number | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', async (next: AppStateStatus) => {
      const s = useSession.getState();
      if (next === 'active') {
        setHidden(false);
        const since = backgroundedAt.current;
        backgroundedAt.current = null;
        if (s.status === 'unlocked' && since != null && Date.now() - since >= timeout * 1000) {
          await s.lock();
        } else if (s.status === 'unlocked' && s.db) {
          // Back within the grace period: catch up on recurring items.
          const r = await processDueRules(s.db, today()).catch(() => null);
          if (r?.posted || r?.commitments) invalidateAll();
        }
      } else {
        setHidden(true);
        if (next === 'background') {
          if (backgroundedAt.current == null) backgroundedAt.current = Date.now();
          if (s.status === 'unlocked' && timeout === 0) await s.lock();
        }
      }
    });
    return () => sub.remove();
  }, [timeout, status]);

  return hidden;
}

function useUnlockedTasks() {
  const status = useSession((s) => s.status);
  const block = useSession((s) => s.settings?.blockScreenshots ?? true);
  const t = useT();
  useEffect(() => {
    // Lock/setup screens are always protected; when unlocked follow the setting.
    if (status !== 'unlocked' || block) ScreenCapture.preventScreenCaptureAsync('mizan').catch(() => undefined);
    else ScreenCapture.allowScreenCaptureAsync('mizan').catch(() => undefined);
  }, [status, block]);

  useEffect(() => {
    if (status !== 'unlocked') return;
    const db = useSession.getState().db;
    if (!db) return;
    (async () => {
      const r = await processDueRules(db, today()).catch(() => null);
      if (r?.posted || r?.commitments) invalidateAll();
      if (r?.posted) Alert.alert(t('recurring'), t('postedN', { n: r.posted }));
      await runScheduledBackupIfDue(db);
      await useSession.getState().reloadSettings();
    })();
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
}

function PrivacyCover() {
  const c = useColors();
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontSize: 48 }}>⚖</Text>
    </View>
  );
}

function Gate() {
  const status = useSession((s) => s.status);
  const mustReset = useSession((s) => s.mustResetSecret);
  const c = useColors();
  const t = useT();
  const hidden = useAutoLock();
  useUnlockedTasks();

  let body: React.ReactNode;
  if (status === 'boot') body = <Loading />;
  else if (status === 'setup') body = <SetupFlow />;
  else if (status === 'locked') body = <LockScreen />;
  else if (mustReset) body = <ResetSecretScreen />;
  else
    body = (
      <ThemeProvider value={c.dark ? { ...DarkTheme, colors: { ...DarkTheme.colors, background: c.bg, card: c.card, primary: c.primary, text: c.text, border: c.border } } : { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: c.bg, card: c.card, primary: c.primary, text: c.text, border: c.border } }}>
        <Stack screenOptions={{ headerTitleStyle: { fontWeight: '700' }, headerShadowVisible: false, headerStyle: { backgroundColor: c.bg }, contentStyle: { backgroundColor: c.bg } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="tx" options={{ title: t('newTransaction'), presentation: 'modal' }} />
          <Stack.Screen name="wallet-form" options={{ title: t('newWallet'), presentation: 'modal' }} />
          <Stack.Screen name="wallet/[id]" options={{ title: t('wallet') }} />
          <Stack.Screen name="budgets" options={{ title: t('budgets') }} />
          <Stack.Screen name="budget-form" options={{ title: t('newBudget'), presentation: 'modal' }} />
          <Stack.Screen name="savings" options={{ title: t('savingsAccounts') }} />
          <Stack.Screen name="goal-form" options={{ title: t('newGoal'), presentation: 'modal' }} />
          <Stack.Screen name="goal-move" options={{ title: t('contribute'), presentation: 'modal' }} />
          <Stack.Screen name="debts" options={{ title: t('debts') }} />
          <Stack.Screen name="debt-form" options={{ title: t('newDebt'), presentation: 'modal' }} />
          <Stack.Screen name="debt/[id]" options={{ title: t('debts') }} />
          <Stack.Screen name="recurring" options={{ title: t('recurring') }} />
          <Stack.Screen name="rule-form" options={{ title: t('newRule'), presentation: 'modal' }} />
          <Stack.Screen name="categories" options={{ title: t('categories') }} />
          <Stack.Screen name="category-form" options={{ title: t('newCategory'), presentation: 'modal' }} />
          <Stack.Screen name="rates" options={{ title: t('rates') }} />
          <Stack.Screen name="settings" options={{ title: t('settings') }} />
          <Stack.Screen name="backup" options={{ title: t('backup') }} />
          <Stack.Screen name="export" options={{ title: t('export') }} />
          <Stack.Screen name="audit" options={{ title: t('auditLog') }} />
          <Stack.Screen name="income" options={{ title: t('incomeSources') }} />
          <Stack.Screen name="income-source-form" options={{ title: t('newSource'), presentation: 'modal' }} />
          <Stack.Screen name="income-source/[id]" options={{ title: t('source') }} />
          <Stack.Screen name="income-record" options={{ title: t('recordPayment'), presentation: 'modal' }} />
          <Stack.Screen name="project-form" options={{ title: t('newProject'), presentation: 'modal' }} />
          <Stack.Screen name="project/[id]" options={{ title: t('projects') }} />
          <Stack.Screen name="allocate" options={{ title: t('allocate'), presentation: 'modal' }} />
          <Stack.Screen name="allocations" options={{ title: t('allocation') }} />
          <Stack.Screen name="allocation-category-form" options={{ title: t('newAllocationCategory'), presentation: 'modal' }} />
          <Stack.Screen name="templates" options={{ title: t('templates') }} />
          <Stack.Screen name="template-form" options={{ title: t('newTemplate'), presentation: 'modal' }} />
          <Stack.Screen name="savings-move" options={{ title: t('savings'), presentation: 'modal' }} />
          <Stack.Screen name="donations" options={{ title: t('donations') }} />
          <Stack.Screen name="donation-form" options={{ title: t('newDonation'), presentation: 'modal' }} />
          <Stack.Screen name="commitments" options={{ title: t('commitments') }} />
          <Stack.Screen name="commitment-form" options={{ title: t('newCommitment'), presentation: 'modal' }} />
          <Stack.Screen name="planning" options={{ title: t('planning') }} />
        </Stack>
      </ThemeProvider>
    );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <StatusBar style={c.dark ? 'light' : 'dark'} />
      {body}
      {hidden && status === 'unlocked' ? <PrivacyCover /> : null}
    </View>
  );
}

export default function RootLayout() {
  useBoot();
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <Gate />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
