import { Feather } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { validatePassword, validatePin } from '../core/security/crypto';
import { errorMessage, useLang, useT } from '../i18n';
import * as auth from '../platform/auth';
import { DatabaseOpenError } from '../platform/database';
import { getUiPrefs } from '../platform/keystore';
import { useSession } from '../state/session';
import { Banner, Button, Card, Chips, Field, Row, Screen, T } from '../ui/components';
import { space, useColors } from '../ui/theme';

function Logo() {
  const c = useColors();
  const t = useT();
  return (
    <View style={{ alignItems: 'center', marginTop: 40, marginBottom: 24 }}>
      <View style={{ width: 76, height: 76, borderRadius: 24, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 40, color: c.primaryText, fontWeight: '800' }}>⚖</Text>
      </View>
      <T size={28} weight="800" style={{ marginTop: 12 }}>{t('appName')}</T>
      <T muted size={13}>{t('tagline')}</T>
    </View>
  );
}

/** Numeric keypad that never shows the system keyboard (no keyboard-app snooping). */
function PinPad({ value, onChange, onSubmit, maxLen = 12, bioButton }: { value: string; onChange: (v: string) => void; onSubmit: () => void; maxLen?: number; bioButton?: React.ReactNode }) {
  const c = useColors();
  const key = (k: string) => (
    <Pressable
      key={k}
      onPress={() => {
        if (k === 'del') onChange(value.slice(0, -1));
        else if (k === 'ok') onSubmit();
        else if (value.length < maxLen) onChange(value + k);
      }}
      style={({ pressed }) => ({ width: 76, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.primarySoft : 'transparent' })}
    >
      {k === 'del' ? <Feather name="delete" size={24} color={c.text} /> : k === 'ok' ? <Feather name="check-circle" size={28} color={c.primary} /> : <Text style={{ fontSize: 28, color: c.text, fontWeight: '500' }}>{k}</Text>}
    </Pressable>
  );
  return (
    <View style={{ alignItems: 'center' }}>
      <Row style={{ justifyContent: 'center', marginBottom: space.lg, minHeight: 20 }} gap={10}>
        {Array.from({ length: Math.max(6, value.length) }).map((_, i) => (
          <View key={i} style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: i < value.length ? c.primary : c.border }} />
        ))}
      </Row>
      <View style={{ direction: 'ltr' }}>
        {[['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['del', '0', 'ok']].map((r, i) => (
          <Row key={i} gap={18} style={{ justifyContent: 'center', marginBottom: 6 }}>{r.map(key)}</Row>
        ))}
      </View>
      {bioButton}
    </View>
  );
}

function SecretEntry({ kind, value, onChange, onSubmit, placeholder }: { kind: 'pin' | 'password'; value: string; onChange: (v: string) => void; onSubmit: () => void; placeholder: string }) {
  if (kind === 'pin') return <PinPad value={value} onChange={onChange} onSubmit={onSubmit} />;
  return (
    <Field
      value={value}
      onChangeText={onChange}
      secureTextEntry
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="off"
      importantForAutofill="no"
      placeholder={placeholder}
      onSubmitEditing={onSubmit}
      returnKeyType="done"
    />
  );
}

/** Choose + confirm a new PIN/password. Calls onDone(secret, kind). */
export function NewSecret({ onDone, title, busy }: { onDone: (secret: string, kind: auth.SecretKind) => void; title: string; busy?: boolean }) {
  const t = useT();
  const [kind, setKind] = useState<auth.SecretKind>('pin');
  const [first, setFirst] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const submit = () => {
    if (first == null) {
      const e = kind === 'pin' ? validatePin(value) : validatePassword(value);
      if (e) return setErr(t(e));
      setFirst(value);
      setValue('');
      setErr(null);
    } else if (value !== first) {
      setErr(t('mismatch'));
      setFirst(null);
      setValue('');
    } else {
      onDone(value, kind);
    }
  };

  return (
    <View>
      <T size={20} weight="700" center style={{ marginBottom: space.sm }}>{title}</T>
      {first == null ? (
        <Chips
          options={[{ value: 'pin', label: t('usePin') }, { value: 'password', label: t('usePassword') }]}
          value={kind}
          onChange={(k) => { setKind(k); setValue(''); setErr(null); }}
        />
      ) : null}
      <T muted center style={{ marginBottom: space.md }}>
        {first == null ? t(kind === 'pin' ? 'createPin' : 'createPassword') : t(kind === 'pin' ? 'confirmPin' : 'confirmPassword')}
      </T>
      {err ? <Banner text={err} /> : null}
      <SecretEntry kind={kind} value={value} onChange={(v) => { setValue(v); setErr(null); }} onSubmit={submit} placeholder="••••••••" />
      {kind === 'password' || busy ? <Button title={t('continue')} onPress={submit} loading={busy} /> : null}
    </View>
  );
}

function RecoveryCodeStep({ code, onConfirmed }: { code: string; onConfirmed: () => void }) {
  const t = useT();
  const c = useColors();
  const [typed, setTyped] = useState('');
  const last = code.split('-').pop()!;
  const ok = typed.trim().toUpperCase() === last;
  return (
    <View>
      <T size={20} weight="700" center>{t('recoveryTitle')}</T>
      <Banner text={t('recoveryIntro')} />
      <Card style={{ alignItems: 'center' }}>
        <Text selectable={false} style={{ fontSize: 20, fontWeight: '700', letterSpacing: 1.5, color: c.text, fontFamily: 'monospace', writingDirection: 'ltr', textAlign: 'center' }}>
          {code.split('-').slice(0, 3).join('-')}
          {'\n'}
          {code.split('-').slice(3).join('-')}
        </Text>
      </Card>
      <Field label={t('recoveryConfirm')} value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} />
      <Button title={t('recoverySaved')} disabled={!ok} onPress={onConfirmed} />
    </View>
  );
}

function BiometricStep({ secret, onDone }: { secret: string; onDone: () => void }) {
  const t = useT();
  const db = useSession((s) => s.db);
  const [busy, setBusy] = useState(false);
  return (
    <View>
      <View style={{ alignItems: 'center', marginBottom: space.lg }}>
        <Feather name="shield" size={48} color={useColors().primary} />
      </View>
      <T size={20} weight="700" center>{t('enableBioTitle')}</T>
      <T muted center style={{ marginVertical: space.md }}>{t('enableBioBody')}</T>
      <Button
        title={t('enableBio')}
        icon="smartphone"
        loading={busy}
        onPress={async () => {
          if (!db) return onDone();
          setBusy(true);
          await auth.enableBiometric(db, secret, t('bioPrompt'));
          setBusy(false);
          onDone();
        }}
      />
      <Button title={t('skip')} variant="ghost" onPress={onDone} style={{ marginTop: space.sm }} />
    </View>
  );
}

/** First-launch: create secret -> show recovery code -> optional biometrics -> dashboard. */
export function SetupFlow() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const [step, setStep] = useState<'secret' | 'code' | 'bio'>('secret');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const secretRef = useRef('');
  const [bioAvailable, setBioAvailable] = useState(false);

  useEffect(() => {
    auth.biometricAvailability().then((a) => setBioAvailable(a.available));
  }, []);

  const finish = async () => {
    const db = (await import('../platform/database')).getDb();
    secretRef.current = '';
    await useSession.getState().unlocked(db);
  };

  return (
    <Screen>
      <Logo />
      {step === 'secret' ? <T muted center style={{ marginBottom: space.lg }}>{t('setupIntro')}</T> : null}
      {err ? <Banner text={err} /> : null}
      {step === 'secret' ? (
        <NewSecret
          title={t('setupTitle')}
          busy={busy}
          onDone={async (secret, kind) => {
            setBusy(true);
            try {
              const r = await auth.setup(secret, kind);
              // Temporarily expose the db for the biometric step (still behind this flow).
              useSession.setState({ db: r.db });
              secretRef.current = secret;
              setCode(r.recoveryCode);
              setStep('code');
            } catch (e) {
              setErr(e instanceof DatabaseOpenError ? t(e.code === 'sqlcipher_missing' ? 'sqlcipher_missing' : 'openError') : errorMessage(lang, e));
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : step === 'code' ? (
        <RecoveryCodeStep code={code} onConfirmed={() => { setCode(''); bioAvailable ? setStep('bio') : finish(); }} />
      ) : (
        <BiometricStep secret={secretRef.current} onDone={finish} />
      )}
    </Screen>
  );
}

function fmtWait(ms: number) {
  return Math.ceil(ms / 1000);
}

export function LockScreen() {
  const t = useT();
  const c = useColors();
  const [kind, setKind] = useState<auth.SecretKind>('pin');
  const [value, setValue] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bio, setBio] = useState(false);
  const [wait, setWait] = useState(0);
  const [mode, setMode] = useState<'unlock' | 'recover'>('unlock');
  const triedBio = useRef(false);

  const tick = useCallback(async () => setWait(await auth.lockoutRemainingMs()), []);
  useEffect(() => {
    tick();
    const i = setInterval(tick, 1000);
    return () => clearInterval(i);
  }, [tick]);

  const tryBio = useCallback(async () => {
    setBusy(true);
    const r = await auth.unlockWithBiometric(t('bioPrompt'));
    setBusy(false);
    if (r.ok) return useSession.getState().unlocked(r.db);
    if (r.reason === 'bio_invalidated') {
      setBio(false);
      setMsg(t('bioInvalidated'));
    }
  }, [t]);

  useEffect(() => {
    (async () => {
      setKind(await auth.secretKind());
      const prefs = await getUiPrefs();
      const av = await auth.biometricAvailability();
      const on = prefs.bioEnabled && av.available;
      setBio(on);
      if (on && !triedBio.current) {
        triedBio.current = true;
        tryBio();
      }
    })();
  }, [tryBio]);

  const submit = async () => {
    if (!value || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = mode === 'recover' ? await auth.unlockWithRecovery(value) : await auth.unlockWithSecret(value);
      if (r.ok) {
        setValue('');
        await useSession.getState().unlocked(r.db, { mustResetSecret: mode === 'recover' });
        return;
      }
      setValue('');
      if (r.reason === 'wrong') setMsg(t('wrongSecret', { n: r.failures ?? 1 }));
      else if (r.reason === 'locked_out') setMsg(t('lockedOut', { s: fmtWait(r.waitMs ?? 0) }));
      else setMsg(t('openError'));
      tick();
    } catch (e) {
      setMsg(e instanceof DatabaseOpenError && e.code === 'sqlcipher_missing' ? t('sqlcipher_missing') : t('openError'));
    } finally {
      setBusy(false);
    }
  };

  const locked = wait > 0;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <Screen>
        <Logo />
        {msg ? <Banner text={msg} /> : null}
        {locked ? <Banner text={t('lockedOut', { s: fmtWait(wait) })} /> : null}
        {mode === 'recover' ? (
          <View>
            <T size={18} weight="700" center>{t('recoverTitle')}</T>
            <T muted center style={{ marginVertical: space.md }}>{t('recoverIntro')}</T>
            <Field label={t('recoveryCode')} value={value} onChangeText={setValue} autoCapitalize="characters" autoCorrect={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" />
            <Button title={t('unlock')} onPress={submit} loading={busy} disabled={locked} />
            <Button title={t('back')} variant="ghost" onPress={() => { setMode('unlock'); setValue(''); }} style={{ marginTop: space.sm }} />
          </View>
        ) : (
          <View pointerEvents={locked ? 'none' : 'auto'} style={{ opacity: locked ? 0.4 : 1 }}>
            <T muted center style={{ marginBottom: space.md }}>{t(kind === 'pin' ? 'enterPin' : 'enterPassword')}</T>
            <SecretEntry kind={kind} value={value} onChange={setValue} onSubmit={submit} placeholder="••••••••" />
            {kind === 'password' ? <Button title={t('unlock')} onPress={submit} loading={busy} /> : null}
            {bio ? <Button title={t('unlockBio')} icon="smartphone" variant="secondary" onPress={tryBio} style={{ marginTop: space.md }} /> : null}
            <Pressable onPress={() => { setMode('recover'); setValue(''); setMsg(null); }} style={{ marginTop: space.lg, alignItems: 'center' }}>
              <T color={c.primary}>{t('forgot')}</T>
            </Pressable>
          </View>
        )}
      </Screen>
    </SafeAreaView>
  );
}

/** After recovery-code unlock: user must set a new PIN/password; a fresh recovery code is issued. */
export function ResetSecretScreen() {
  const t = useT();
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Screen>
      <Logo />
      {code ? (
        <RecoveryCodeStep code={code} onConfirmed={() => useSession.getState().clearMustReset()} />
      ) : (
        <NewSecret
          title={t('setNewSecret')}
          busy={busy}
          onDone={async (secret, kind) => {
            setBusy(true);
            const ok = await auth.resetSecretAfterRecovery(secret, kind);
            setBusy(false);
            if (ok) setCode(ok);
          }}
        />
      )}
    </Screen>
  );
}
