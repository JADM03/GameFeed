import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RegionCode } from '@shared/regions';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SUPPORTED_REGIONS } from '@shared/regions';
import { createFileStore, migrateFromAsyncStorage } from './fileStore';
import { fetchLatest, loadCached, type CatalogData, type KeyValueStore } from './catalogClient';

export type CatalogState =
  | { status: 'loading' }
  | { status: 'ready'; data: CatalogData }
  | { status: 'error'; error: Error };

const LOADING: CatalogState = { status: 'loading' };
const LEGACY_KEYS = ['catalog:v1', ...SUPPORTED_REGIONS.map((r) => `prices:v1:${r}`)];
// Built lazily: the file store touches the native module, which tests that inject a store never need.
let defaultStore: KeyValueStore | undefined;
const fileStore = () => (defaultStore ??= createFileStore());

export function useCatalogData(
  region: RegionCode,
  deps: { fetchFn?: typeof fetch; store?: KeyValueStore; legacyStore?: KeyValueStore } = {},
): CatalogState & { retry(): void; refresh(): void; refreshFailed: boolean } {
  const depsRef = useRef(deps);
  depsRef.current = deps;
  // The state is tagged with the region it was loaded for, so a region change
  // reads as `loading` immediately instead of showing the previous region's data.
  const [tagged, setTagged] = useState<{ region: RegionCode; state: CatalogState }>({ region, state: LOADING });
  const [attempt, setAttempt] = useState(0);
  // The cached catalog is showing but the background fetch failed: a later refresh() can still update it.
  const [failedFor, setFailedFor] = useState<RegionCode | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  useEffect(() => {
    const fetchFn = depsRef.current.fetchFn ?? fetch;
    const store = depsRef.current.store ?? fileStore();
    let cancelled = false;
    let cached: CatalogData | null = null;
    const set = (state: CatalogState) => { if (!cancelled) setTagged({ region, state }); };
    set(LOADING);
    setFailedFor(null);
    (async () => {
      // The cache used to live in AsyncStorage: move it over once, then the old keys are gone.
      await migrateFromAsyncStorage(depsRef.current.legacyStore ?? AsyncStorage, store, LEGACY_KEYS);
      try {
        cached = await loadCached(store, region);
        if (cached) set({ status: 'ready', data: cached });
      } catch { /* cache unreadable: fall through to network */ }
      try {
        const data = await fetchLatest(fetchFn, store, region, cached);
        if (data !== cached) set({ status: 'ready', data });
      } catch (e) {
        if (!cached) set({ status: 'error', error: e instanceof Error ? e : new Error(String(e)) });
        else if (!cancelled) setFailedFor(region);
      }
    })();
    return () => { cancelled = true; };
  }, [region, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  /** Fetches fresh data without going through `loading`: what is showing stays until the new data arrives. */
  const refresh = useCallback(() => {
    const fetchFn = depsRef.current.fetchFn ?? fetch;
    const store = depsRef.current.store ?? fileStore();
    loadCached(store, region).catch(() => null).then((cached) => fetchLatest(fetchFn, store, region, cached)).then(
      (data) => { if (alive.current) { setTagged({ region, state: { status: 'ready', data } }); setFailedFor(null); } },
      () => {},
    );
  }, [region]);

  const state = tagged.region === region ? tagged.state : LOADING;
  return { ...state, retry, refresh, refreshFailed: failedFor === region };
}
