import Constants from 'expo-constants';
import { reloadAppAsync } from 'expo';
import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { checkIntegrity } from '../core/engine';
import { isValidCurrency, parseAmount, toDecimalString } from '../core/money';
import { validatePassword, validatePin } from '../core/security/crypto';
import { applyDirection, useT } from '../i18n';
import * as auth from '../platform/auth';
import { showError, useSettings } from '../state/queries';
import { requireDb, useSession } from '../state/session';
import { Banner, Button, Card, Chips, Field, Row, Screen, SectionTitle, T, ToggleRow } from '../ui/components';
import { space } from '../ui/theme';

export default function Settings() {
  const t = useT();
  const s = useSettings();
  const set = useSession((x) => x.setSettings);
  const [bioAvail, setBioAvail] = useState(false);
  const [secretPrompt, setSecretPrompt] = useState<null | 'bio' | 'change' | 'recovery'>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [nextKind, setNextKind] = useState<auth.SecretKind>('pin');
  const [newCode, setNewCode] = useState<string | null>(null);
  const [newCur, setNewCur] = useState('');
  const [limit, setLimit] = useState(s.dailyLimit ? toDecimalString(s.dailyLimit, s.dailyLimitCurrency ?? s.baseCurrency) : '');
  const [erase, setErase] = useState('');

  useEffect(() => {
    auth.biometricAvailability().then((a) => setBioAvail(a.available));
  }, []);

  const changeLanguage = async (lang: 'ar' | 'en') => {
    await set({ language: lang });
    if (applyDirection(lang)) {
      Alert.alert(t('language'), t('restartForLanguage'), [{ text: t('ok'), onPress: () => reloadAppAsync() }]);
    }
  };

  const runSecretAction = async () => {
    try {
      if (secretPrompt === 'bio') {
        const r = await auth.enableBiometric(requireDb(), current, t('bioPrompt'));
        if (r !== 'ok') Alert.alert(t('error'), r === 'wrong' ? t('wrongSecret', { n: 1 }) : t('bioUnavailable'));
      } else if (secretPrompt === 'change') {
        const e = nextKind === 'pin' ? validatePin(next) : validatePassword(next);
        if (e) return Alert.alert(t('error'), t(e));
        const ok = await auth.changeSecret({ kind: 'secret', value: current }, next, nextKind);
        Alert.alert(ok ? t('done') : t('error'), ok ? t('changeSecret') : t('wrongSecret', { n: 1 }));
      } else if (secretPrompt === 'recovery') {
        const code = await auth.regenerateRecoveryCode(current);
        if (!code) Alert.alert(t('error'), t('wrongSecret', { n: 1 }));
        setNewCode(code);
      }
      await useSession.getState().reloadSettings();
    } catch (e) {
      showError(e);
    } finally {
      setCurrent('');
      setNext('');
      setSecretPrompt(null);
    }
  };

  return (
    <Screen>
      <SectionTitle>{t('appearance')}</SectionTitle>
      <Card>
        <Chips label={t('language')} value={s.language} onChange={changeLanguage} options={[{ value: 'ar', label: 'العربية' }, { value: 'en', label: 'English' }]} />
        <Chips label={t('theme')} value={s.theme} onChange={(v) => set({ theme: v })} options={(['system', 'light', 'dark'] as const).map((v) => ({ value: v, label: t(`theme_${v}`) }))} />
      </Card>

      <SectionTitle>{t('currencies')}</SectionTitle>
      <Card>
        <Chips label={t('baseCurrency')} value={s.baseCurrency} onChange={(v) => set({ baseCurrency: v })} options={s.currencies.map((c) => ({ value: c, label: c }))} />
        <Row>
          <View style={{ flex: 1 }}>
            <Field placeholder="GBP, TRY, AED…" value={newCur} onChangeText={(v) => setNewCur(v.toUpperCase())} autoCapitalize="characters" maxLength={3} />
          </View>
          <Button
            title={t('add')}
            variant="secondary"
            onPress={() => {
              if (isValidCurrency(newCur) && !s.currencies.includes(newCur)) set({ currencies: [...s.currencies, newCur] });
              setNewCur('');
            }}
            style={{ marginBottom: space.md }}
          />
        </Row>
        <Field
          label={`${t('dailyLimitSetting')} (${s.baseCurrency})`}
          value={limit}
          onChangeText={setLimit}
          keyboardType="decimal-pad"
          onEndEditing={() => {
            try {
              set({ dailyLimit: limit ? parseAmount(limit, s.baseCurrency) : null, dailyLimitCurrency: limit ? s.baseCurrency : null });
            } catch (e) {
              showError(e);
            }
          }}
        />
      </Card>

      <Card>
        <ToggleRow label={t('smartAllocation')} value={s.smartAllocation} onChange={(v) => set({ smartAllocation: v })} />
      </Card>

      <SectionTitle>{t('security')}</SectionTitle>
      <Card>
        <Chips label={t('autoLock')} value={String(s.lockTimeoutSec)} onChange={(v) => set({ lockTimeoutSec: Number(v) })} options={[0, 30, 60, 300, 900].map((n) => ({ value: String(n), label: t(`lock_${n}`) }))} />
        <ToggleRow
          label={t('biometrics')}
          value={s.biometricEnabled}
          disabled={!bioAvail && !s.biometricEnabled}
          hint={!bioAvail ? t('bioUnavailable') : t('enableBioBody')}
          onChange={async (v) => {
            if (v) setSecretPrompt('bio');
            else {
              await auth.disableBiometric(requireDb());
              await useSession.getState().reloadSettings();
            }
          }}
        />
        <ToggleRow label={t('blockScreenshots')} value={s.blockScreenshots} onChange={(v) => set({ blockScreenshots: v })} />
        <Button title={t('changeSecret')} variant="secondary" icon="key" onPress={() => setSecretPrompt('change')} style={{ marginBottom: space.sm }} />
        <Button title={t('newRecoveryCode')} variant="secondary" icon="file-text" onPress={() => setSecretPrompt('recovery')} />
        {secretPrompt ? (
          <View style={{ marginTop: space.md }}>
            <Field label={t('currentSecret')} value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" />
            {secretPrompt === 'change' ? (
              <>
                <Chips value={nextKind} onChange={setNextKind} options={[{ value: 'pin', label: t('usePin') }, { value: 'password', label: t('usePassword') }]} />
                <Field label={t(nextKind === 'pin' ? 'createPin' : 'createPassword')} value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" keyboardType={nextKind === 'pin' ? 'number-pad' : 'default'} />
              </>
            ) : null}
            <Row>
              <Button title={t('confirm')} onPress={runSecretAction} />
              <Button title={t('cancel')} variant="ghost" onPress={() => setSecretPrompt(null)} />
            </Row>
          </View>
        ) : null}
        {newCode ? (
          <View style={{ marginTop: space.md }}>
            <Banner text={t('recoveryIntro')} />
            <T size={18} weight="700" center style={{ fontFamily: 'monospace' }}>{newCode}</T>
            <Button title={t('recoverySaved')} variant="ghost" onPress={() => setNewCode(null)} />
          </View>
        ) : null}
      </Card>

      <SectionTitle>{t('dataIntegrity')}</SectionTitle>
      <Card>
        <Button
          title={t('dataIntegrity')}
          variant="secondary"
          icon="check-circle"
          onPress={async () => {
            const r = await checkIntegrity(requireDb());
            Alert.alert(t('dataIntegrity'), r.ok ? t('integrityOk') : t('integrityIssues', { x: [...r.sqlite.filter((x) => x !== 'ok'), ...r.issues.map((i) => `${i.code} (${i.count})`)].join(', ') }));
          }}
        />
      </Card>

      <SectionTitle>{t('eraseAll')}</SectionTitle>
      <Card>
        <T muted size={13}>{t('eraseConfirm')}</T>
        <Field value={erase} onChangeText={setErase} autoCapitalize="characters" />
        <Button
          title={t('eraseAll')}
          variant="danger"
          disabled={erase !== 'ERASE'}
          onPress={async () => {
            await useSession.getState().lock();
            await auth.eraseAll();
            useSession.getState().setStatus('setup');
          }}
        />
      </Card>

      <Card>
        <T weight="700">{t('privacy')}</T>
        <T muted size={13}>{t('privacyBody')}</T>
        <T muted size={12} style={{ marginTop: space.sm }}>{t('version')} {Constants.expoConfig?.version}</T>
      </Card>
    </Screen>
  );
}
