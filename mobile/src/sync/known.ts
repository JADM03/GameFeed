import type { KeyValueStore } from '../data/catalogClient';
import type { Fingerprint } from './fingerprint';

/** What this device knows the server holds: the date of each document, plus the ones the app cannot read. */
export interface Known { times: Record<string, number>; skipped: Fingerprint }

/** Remembers it between starts for one account at a time. Never throws: at worst nothing is known and everything is read. */
export interface KnownStore {
  load(uid: string): Promise<Known | null>;
  save(uid: string, known: Known): Promise<void>;
  clear(): Promise<void>;
}

function isKnown(x: unknown): x is Known & { uid: string } {
  const k = x as (Known & { uid: string }) | null;
  return !!k && typeof k === 'object' && typeof k.uid === 'string'
    && !!k.times && typeof k.times === 'object' && Object.values(k.times).every((t) => typeof t === 'number')
    && !!k.skipped && typeof k.skipped.count === 'number' && typeof k.skipped.sum === 'number';
}

export function createKnownStore(store: KeyValueStore, key: string): KnownStore {
  return {
    async load(uid) {
      try {
        const parsed: unknown = JSON.parse((await store.getItem(key)) ?? 'null');
        return isKnown(parsed) && parsed.uid === uid ? { times: parsed.times, skipped: parsed.skipped } : null;
      } catch {
        return null;
      }
    },
    async save(uid, known) {
      await store.setItem(key, JSON.stringify({ uid, ...known })).catch(() => {});
    },
    async clear() {
      await store.removeItem(key).catch(() => {});
    },
  };
}
