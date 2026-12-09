/**
 * File output: write to the app's private cache, then let the user choose
 * where it goes (system share sheet, or an Android folder picked via SAF).
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export function cacheFile(name: string): File {
  const dir = new Directory(Paths.cache, 'exports');
  if (!dir.exists) dir.create({ intermediates: true });
  const f = new File(dir, name);
  if (f.exists) f.delete();
  f.create();
  return f;
}

export async function writeTemp(name: string, content: string | Uint8Array): Promise<File> {
  const f = cacheFile(name);
  await f.write(content);
  return f;
}

export async function shareFile(f: File, mimeType: string, dialogTitle?: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('sharing_unavailable');
  await Sharing.shareAsync(f.uri, { mimeType, dialogTitle, UTI: mimeType === 'application/pdf' ? 'com.adobe.pdf' : undefined });
}

/** Lets the user pick a folder (Android: any SAF location incl. SD card / USB) and writes the file there. */
export async function saveToPickedFolder(name: string, mimeType: string, content: string | Uint8Array, folderUri?: string | null): Promise<{ uri: string; folder: string } | null> {
  if (Platform.OS !== 'android') return null;
  const dir = folderUri ? new Directory(folderUri) : await Directory.pickDirectoryAsync();
  if (!dir) return null;
  const f = dir.createFile(name, mimeType);
  await f.write(content);
  return { uri: f.uri, folder: dir.uri };
}

/** Clears temporary export files (they may contain unencrypted data). */
export function clearExportCache(): void {
  try {
    const dir = new Directory(Paths.cache, 'exports');
    if (dir.exists) dir.delete();
  } catch {
    /* ignore */
  }
}

export async function pickFile(): Promise<{ name: string; bytes: Uint8Array } | null> {
  const r = await File.pickFileAsync({});
  if (r.canceled || !r.result) return null;
  const f = r.result;
  return { name: f.name, bytes: await f.bytes() };
}

export function privateDir(name: string): Directory {
  const dir = new Directory(Paths.document, name);
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}
