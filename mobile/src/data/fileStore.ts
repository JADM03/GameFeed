import { Directory, File, Paths } from 'expo-file-system';
import type { KeyValueStore } from './catalogClient';

// Keys like `prices:v1:es` are not safe file names everywhere: every other character becomes `~` + hex.
// `~` itself is escaped too, so two different keys never share a file.
const fileName = (key: string) =>
  key.replace(/[^A-Za-z0-9._-]/g, (c) => `~${c.charCodeAt(0).toString(16).padStart(2, '0')}`) + '.json';

/** A key-value store with one file per key under the app's document directory (no AsyncStorage entry-size limit). */
export function createFileStore(dirName = 'catalog-cache'): KeyValueStore {
  const dir = new Directory(Paths.document, dirName);
  const file = (key: string) => new File(dir, fileName(key));
  return {
    async getItem(key) {
      const f = file(key);
      return f.exists ? f.text() : null;
    },
    async setItem(key, value) {
      dir.create({ intermediates: true, idempotent: true });
      await file(key).write(value);
    },
    async removeItem(key) {
      const f = file(key);
      if (f.exists) f.delete();
    },
  };
}

/** Copies each present key from `from` to `to`, then removes it from `from`. A key that fails to copy stays where it was. */
export async function migrateFromAsyncStorage(from: KeyValueStore, to: KeyValueStore, keys: string[]): Promise<void> {
  for (const key of keys) {
    try {
      const value = await from.getItem(key);
      if (value === null) continue;
      await to.setItem(key, value);
      await from.removeItem(key);
    } catch { /* leave the key in place; the next start tries again */ }
  }
}
