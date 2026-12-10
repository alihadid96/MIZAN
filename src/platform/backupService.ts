import Constants from 'expo-constants';
import { File } from 'expo-file-system';
import {
  backupFileName, decryptBackup, deriveBackupKey, encryptBackup, restoreSnapshot, snapshot, summarize, type BackupPayload,
} from '../core/backup/backup';
import type { Db } from '../core/db/types';
import { getSettings, updateSettings } from '../core/engine';
import { fromHex, toHex } from '../core/util';
import { privateDir, saveToPickedFolder, shareFile, writeTemp } from './files';
import { getLocalBackupKey } from './database';
import * as ks from './keystore';

export const BACKUP_MIME = 'application/octet-stream';
const appVersion = () => Constants.expoConfig?.version ?? '1.0.0';

export async function createBackupBytes(db: Db, password: string): Promise<{ name: string; bytes: Uint8Array }> {
  const payload = await snapshot(db, appVersion());
  return { name: backupFileName(), bytes: await encryptBackup(payload, { password }) };
}

export async function shareBackup(db: Db, password: string): Promise<void> {
  const { name, bytes } = await createBackupBytes(db, password);
  const f = await writeTemp(name, bytes);
  try {
    await shareFile(f, BACKUP_MIME, name);
  } finally {
    // Encrypted, but no reason to leave copies around.
    setTimeout(() => f.exists && f.delete(), 60_000);
  }
}

export async function saveBackupToFolder(db: Db, password: string): Promise<string | null> {
  const { name, bytes } = await createBackupBytes(db, password);
  const r = await saveToPickedFolder(name, BACKUP_MIME, bytes);
  return r?.uri ?? null;
}

export async function readBackup(bytes: Uint8Array, password: string): Promise<{ payload: BackupPayload; summary: ReturnType<typeof summarize> }> {
  const payload = await decryptBackup(bytes, password);
  return { payload, summary: summarize(payload) };
}

/**
 * Restore with mandatory safety backup: current data is first saved (encrypted
 * with the same password the user just proved) into the app's private folder.
 * The password may be empty when restoring an on-device safety backup: then the
 * on-device key is used.
 */
export async function restoreWithSafetyBackup(db: Db, payload: BackupPayload, password: string): Promise<string> {
  const local = getLocalBackupKey();
  const safety = password
    ? await createBackupBytes(db, password)
    : { name: backupFileName(), bytes: await encryptBackup(await snapshot(db, appVersion()), { key: local!, salt: '6d697a616e2d6c6f63616c2d6b657931', iter: 10_000 }) };
  const dir = privateDir('safety-backups');
  const name = `before-restore-${safety.name}`;
  const f = new File(dir, name);
  f.create();
  await f.write(safety.bytes);
  pruneDir(dir.list().filter((x): x is File => x instanceof File), 5);
  await restoreSnapshot(db, payload);
  return name;
}

function pruneDir(files: File[], keep: number) {
  const sorted = files.sort((a, b) => b.name.localeCompare(a.name));
  for (const f of sorted.slice(keep)) f.delete();
}

// ---- Scheduled local backups ----------------------------------------------

interface StoredBackupKey {
  key: string;
  salt: string;
  iter: number;
}

export async function setScheduledBackupPassword(password: string): Promise<void> {
  const k = await deriveBackupKey(password);
  await ks.setJson(ks.KEYS.backupKey, { key: toHex(k.key), salt: k.salt, iter: k.iter } satisfies StoredBackupKey);
  k.key.fill(0);
}

export async function hasScheduledBackupPassword(): Promise<boolean> {
  return (await ks.getJson(ks.KEYS.backupKey)) != null;
}

export async function setAutoBackupFolder(uri: string | null): Promise<void> {
  if (uri) await ks.setJson(ks.KEYS.backupDir, uri);
  else await ks.remove(ks.KEYS.backupDir);
}

export async function getAutoBackupFolder(): Promise<string | null> {
  return ks.getJson<string>(ks.KEYS.backupDir);
}

export function listLocalBackups(): File[] {
  const dir = privateDir('auto-backups');
  return dir
    .list()
    .filter((x): x is File => x instanceof File && x.name.endsWith('.mizan'))
    .sort((a, b) => b.name.localeCompare(a.name));
}

/** Runs on unlock/foreground: creates a backup if one is due. Never throws. */
export async function runScheduledBackupIfDue(db: Db, now = new Date()): Promise<boolean> {
  try {
    const s = await getSettings(db);
    if (s.autoBackup === 'off') return false;
    const stored = await ks.getJson<StoredBackupKey>(ks.KEYS.backupKey);
    if (!stored) return false;
    const interval = s.autoBackup === 'daily' ? 86_400_000 : 7 * 86_400_000;
    if (s.lastAutoBackupAt && now.getTime() - Date.parse(s.lastAutoBackupAt) < interval) return false;

    const payload = await snapshot(db, appVersion());
    const bytes = await encryptBackup(payload, { key: fromHex(stored.key), salt: stored.salt, iter: stored.iter });
    const name = backupFileName(now);
    const dir = privateDir('auto-backups');
    const f = new File(dir, name);
    if (f.exists) f.delete();
    f.create();
    await f.write(bytes);
    pruneDir(listLocalBackups(), s.autoBackupKeep);

    const folder = await getAutoBackupFolder();
    if (folder) await saveToPickedFolder(name, BACKUP_MIME, bytes, folder).catch(() => null);

    await updateSettings(db, { lastAutoBackupAt: now.toISOString() });
    return true;
  } catch {
    return false;
  }
}

// ---- Safety backups (pre-migration & before-restore) -----------------------

export function listSafetyBackups(): File[] {
  return privateDir('safety-backups')
    .list()
    .filter((x): x is File => x instanceof File && x.name.endsWith('.mizan'))
    .sort((a, b) => b.name.localeCompare(a.name));
}

/**
 * Opens a safety backup: pre-migration snapshots are encrypted with the on-device
 * key (available while unlocked); before-restore snapshots use the password of
 * the backup that was being restored.
 */
export async function readSafetyBackup(name: string, password?: string): Promise<{ payload: BackupPayload; summary: ReturnType<typeof summarize> }> {
  const f = listSafetyBackups().find((x) => x.name === name);
  if (!f) throw new Error('not_a_backup');
  const bytes = await f.bytes();
  const key = getLocalBackupKey();
  if (key) {
    try {
      const payload = await decryptBackup(bytes, key);
      return { payload, summary: summarize(payload) };
    } catch {
      /* not encrypted with the local key: fall through to password */
    }
  }
  if (!password) throw new Error('wrong_password_or_tampered');
  return readBackup(bytes, password);
}
