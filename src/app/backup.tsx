import React, { useEffect, useState } from 'react';
import { Alert, Platform } from 'react-native';
import type { BackupPayload } from '../core/backup/backup';
import { errorMessage, useLang, useT } from '../i18n';
import {
  getAutoBackupFolder, hasScheduledBackupPassword, listLocalBackups, listSafetyBackups, readBackup, readSafetyBackup, restoreWithSafetyBackup, runScheduledBackupIfDue,
  saveBackupToFolder, setAutoBackupFolder, setScheduledBackupPassword, shareBackup,
} from '../platform/backupService';
import { pickFile } from '../platform/files';
import { Directory } from 'expo-file-system';
import { useSettings } from '../state/queries';
import { invalidateAll, requireDb, useSession } from '../state/session';
import { Banner, Button, Card, Chips, Field, ListItem, Screen, SectionTitle, T } from '../ui/components';
import { space } from '../ui/theme';

export default function BackupScreen() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const s = useSettings();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [rpw, setRpw] = useState('');
  const [loaded, setLoaded] = useState<{ payload: BackupPayload; summary: Record<string, string | number> } | null>(null);
  const [typed, setTyped] = useState('');
  const [schedPw, setSchedPw] = useState('');
  const [hasSched, setHasSched] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  const [local, setLocal] = useState<string[]>([]);
  const [safety, setSafety] = useState<string[]>([]);
  const [safetyPick, setSafetyPick] = useState<string | null>(null);
  const [safetyPw, setSafetyPw] = useState('');

  const refresh = async () => {
    setHasSched(await hasScheduledBackupPassword());
    setFolder(await getAutoBackupFolder());
    try {
      setLocal(listLocalBackups().map((f) => f.name));
      setSafety(listSafetyBackups().map((f) => f.name));
    } catch {
      setLocal([]);
    }
  };
  useEffect(() => {
    refresh();
  }, []);

  const err = (e: unknown) => Alert.alert(t('error'), errorMessage(lang, e));
  const pwOk = pw.length >= 8;

  const doRestore = async () => {
    if (!loaded) return;
    setBusy('restore');
    try {
      const safety = await restoreWithSafetyBackup(requireDb(), loaded.payload, rpw);
      await useSession.getState().reloadSettings();
      invalidateAll();
      setLoaded(null);
      setFile(null);
      setRpw('');
      setTyped('');
      Alert.alert(t('restored'), t('safetyBackupSaved', { f: safety }));
    } catch (e) {
      err(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <SectionTitle>{t('createBackup')}</SectionTitle>
      <Card>
        <Field label={t('backupPassword')} value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" hint={t('backupPasswordHint')} error={pw && !pwOk ? t('password_too_short') : null} />
        <Button title={t('shareBackup')} icon="share-2" disabled={!pwOk} loading={busy === 'share'} onPress={async () => {
          setBusy('share');
          try { await shareBackup(requireDb(), pw); } catch (e) { err(e); } finally { setBusy(null); }
        }} />
        {Platform.OS === 'android' ? (
          <Button title={t('saveTo')} icon="folder" variant="secondary" style={{ marginTop: space.sm }} disabled={!pwOk} loading={busy === 'folder'} onPress={async () => {
            setBusy('folder');
            try {
              const uri = await saveBackupToFolder(requireDb(), pw);
              if (uri) Alert.alert(t('backupCreated'), decodeURIComponent(uri.split('/').pop() ?? ''));
            } catch (e) { err(e); } finally { setBusy(null); }
          }} />
        ) : null}
      </Card>

      <SectionTitle>{t('restore')}</SectionTitle>
      <Card>
        <Banner text={t('restoreWarning')} />
        <Button title={file ? file.name : t('pickBackup')} icon="file" variant="secondary" onPress={async () => {
          try {
            const f = await pickFile();
            if (f) { setFile(f); setLoaded(null); }
          } catch (e) { err(e); }
        }} />
        {file ? (
          <>
            <Field label={t('backupPassword')} value={rpw} onChangeText={setRpw} secureTextEntry autoCapitalize="none" style={{ marginTop: space.md }} />
            <Button title={t('verify')} icon="shield" loading={busy === 'verify'} disabled={!rpw} onPress={async () => {
              setBusy('verify');
              try {
                const r = await readBackup(file.bytes, rpw);
                setLoaded(r);
              } catch (e) { err(e); } finally { setBusy(null); }
            }} />
          </>
        ) : null}
        {loaded ? (
          <>
            <Banner tone="info" text={`${t('verifyOk')} — ${t('restoreSummary', { d: String(loaded.summary.createdAt).slice(0, 16).replace('T', ' '), w: loaded.summary.wallets, t: loaded.summary.transactions, b: loaded.summary.budgets, g: loaded.summary.goals, x: loaded.summary.debts })}`} />
            <Field label={t('typeRestore')} value={typed} onChangeText={setTyped} autoCapitalize="characters" />
            <Button title={t('restore')} variant="danger" icon="rotate-ccw" disabled={typed !== 'RESTORE'} loading={busy === 'restore'} onPress={doRestore} />
          </>
        ) : null}
      </Card>

      <SectionTitle>{t('autoBackup')}</SectionTitle>
      <Card>
        {!hasSched ? <T muted size={13} style={{ marginBottom: space.sm }}>{t('autoBackupNeedsPassword')}</T> : null}
        <Field label={t('backupPassword')} value={schedPw} onChangeText={setSchedPw} secureTextEntry autoCapitalize="none" hint={t('backupPasswordHint')} />
        <Button title={t('save')} variant="secondary" disabled={schedPw.length < 8} onPress={async () => {
          await setScheduledBackupPassword(schedPw);
          setSchedPw('');
          refresh();
        }} />
        <Chips
          label={t('autoBackup')}
          value={s.autoBackup}
          onChange={async (v) => {
            if (v !== 'off' && !hasSched) return Alert.alert(t('autoBackup'), t('autoBackupNeedsPassword'));
            await useSession.getState().setSettings({ autoBackup: v, lastAutoBackupAt: null });
            await runScheduledBackupIfDue(requireDb());
            await useSession.getState().reloadSettings();
            refresh();
          }}
          options={(['off', 'daily', 'weekly'] as const).map((v) => ({ value: v, label: t(`auto_${v}`) }))}
        />
        <T muted size={12}>{t('keepLast', { n: s.autoBackupKeep })}{s.lastAutoBackupAt ? ` · ${t('lastBackup', { d: s.lastAutoBackupAt.slice(0, 16).replace('T', ' ') })}` : ''}</T>
        {Platform.OS === 'android' ? (
          <Button
            title={folder ? `${t('autoFolder')}: ✓` : t('autoFolder')}
            variant="ghost"
            icon="folder-plus"
            onPress={async () => {
              if (folder) { await setAutoBackupFolder(null); return refresh(); }
              try {
                const d = await Directory.pickDirectoryAsync();
                if (d) await setAutoBackupFolder(d.uri);
              } catch (e) { err(e); }
              refresh();
            }}
          />
        ) : null}
      </Card>

      {safety.length ? (
        <>
          <SectionTitle>{t('safetyBackups')}</SectionTitle>
          <Card>
            {safety.map((n) => (
              <ListItem key={n} icon="shield" title={n} onPress={() => { setSafetyPick(n); setSafetyPw(''); }} />
            ))}
            {safetyPick ? (
              <>
                {safetyPick.startsWith('before-restore') ? <Field label={t('backupPassword')} value={safetyPw} onChangeText={setSafetyPw} secureTextEntry autoCapitalize="none" /> : null}
                <Button title={t('verify')} icon="shield" variant="secondary" onPress={async () => {
                  try {
                    const r = await readSafetyBackup(safetyPick, safetyPw || undefined);
                    setLoaded(r);
                    setRpw(safetyPw);
                  } catch (e) { err(e); }
                }} />
              </>
            ) : null}
          </Card>
        </>
      ) : null}

      {local.length ? (
        <>
          <SectionTitle>{t('localBackups')}</SectionTitle>
          <Card>{local.map((n) => <ListItem key={n} icon="lock" title={n} />)}</Card>
        </>
      ) : null}
    </Screen>
  );
}
