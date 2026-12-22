import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CatalogGame } from '@shared/catalog';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useNetwork } from '../net/NetworkProvider';
import type { KeyValueStore } from '../data/catalogClient';
import { useReadySession } from '../auth/AuthProvider';
import { useProfile } from '../feed/ProfileProvider';
import { isFirebaseConfigured } from '../firebase/config';
import {
  emptySaved, findFolderByName, INTERESTED, isSaved, mergeSaved, normalizeFolderName, savedReducer,
  type SavedAction, type SavedGame, type SavedState,
} from './saved';
import { firestoreSavedRemote, type SavedRemote } from './savedRemote';
import { sameSaved, syncSaved } from './savedSync';
import { loadSaved, saveSaved } from './savedStore';

const SAVE_DEBOUNCE_MS = 500;
const SYNC_DEBOUNCE_MS = 2000;

export interface SavedApi {
  state: SavedState;
  /** The stored state has been read; before that `state` is empty. */
  loaded: boolean;
  isSaved(appid: number): boolean;
  /** Saves or unsaves; returns what "Undo" needs. */
  toggle(game: CatalogGame): { saved: boolean; undo(): void };
  save(game: CatalogGame, folders?: string[]): void;
  /** Removes a saved game by id (works for games no longer in the catalog). */
  unsave(appid: number): void;
  /** Puts a saved game back exactly as given (also for games no longer in the catalog). */
  restore(game: SavedGame): void;
  setFolders(appid: number, folders: string[]): void;
  /** Id of the new folder or of the existing one with that name; null when the name is not valid. */
  createFolder(name: string): string | null;
  renameFolder(id: string, name: string): boolean;
  deleteFolder(id: string): void;
  emptyFolder(id: string): void;
  /** Ensures the system folder and saves the game in all and in it. */
  saveInterested(game: CatalogGame): void;
  /** Takes the game out of the system folder; with no other folder left it is no longer saved. */
  unsaveInterested(appid: number): void;
}

const SavedContext = createContext<SavedApi | null>(null);

type Op =
  | { kind: 'toggle'; game: CatalogGame; now: number }
  | { kind: 'save'; game: CatalogGame; folders?: string[]; now: number }
  | { kind: 'saveInterested'; game: CatalogGame; now: number }
  | { kind: 'action'; action: SavedAction };

function brief(g: CatalogGame) {
  return { appid: g.appid, name: g.name, headerImage: g.headerImage };
}

/** Applies an operation to a state; `added` is the game when the operation effectively saved it (it records a signal). */
function applyOp(s: SavedState, op: Op): { next: SavedState; added: CatalogGame | null } {
  switch (op.kind) {
    case 'toggle': {
      if (isSaved(s, op.game.appid)) return { next: savedReducer(s, { type: 'unsave', appid: op.game.appid, now: op.now }), added: null };
      return { next: savedReducer(s, { type: 'save', game: brief(op.game), now: op.now }), added: op.game };
    }
    case 'save':
      return { next: savedReducer(s, { type: 'save', game: brief(op.game), folders: op.folders, now: op.now }), added: op.game };
    case 'saveInterested': {
      const withFolder = savedReducer(s, { type: 'ensureInterested', now: op.now });
      const existing = withFolder.games[String(op.game.appid)];
      const next = existing && !existing.deleted
        ? savedReducer(withFolder, { type: 'setFolders', appid: op.game.appid, folders: [...new Set([...existing.folders, INTERESTED])], now: op.now })
        : savedReducer(withFolder, { type: 'save', game: brief(op.game), folders: [INTERESTED], now: op.now });
      return { next, added: null };
    }
    case 'action':
      return { next: savedReducer(s, op.action), added: null };
  }
}

interface Props {
  children: ReactNode;
  store?: KeyValueStore;
  now?: () => number;
  /** Defaults to Firestore, created only when Firebase is configured and a session is ready. */
  remote?: SavedRemote;
  newId?: () => string;
}

const defaultNewId = () => `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export function SavedProvider({ children, store, now = Date.now, remote, newId = defaultNewId }: Props) {
  const { record } = useProfile();
  const session = useReadySession();
  const uid = session?.uid ?? null;
  const storeRef = useRef<KeyValueStore>(store ?? AsyncStorage);
  const [state, setState] = useState<SavedState>(emptySaved);
  const [loaded, setLoaded] = useState(false);
  // Actions made before the stored state has loaded are replayed on top of it.
  const pending = useRef<Op[] | null>([]);
  // Synchronous mirror of the state, so an action can tell whether it was effective.
  const stateRef = useRef<SavedState>(state);

  useEffect(() => {
    let cancelled = false;
    loadSaved(storeRef.current)
      .catch(emptySaved)
      .then((stored) => {
        if (cancelled) return;
        const ops = pending.current ?? [];
        pending.current = null;
        // Each queued operation is resolved against the stored state, so only effective saves record a signal.
        let next = stored;
        for (const op of ops) {
          const r = applyOp(next, op);
          if (r.added && r.next !== next) record('save', r.added.genres);
          next = r.next;
        }
        stateRef.current = next;
        setState(next);
        setLoaded(true);
      });
    return () => { cancelled = true; };
    // Runs once, on mount; `record` only reports.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Sync with the remote (only with a ready session and a remote) ---
  const uidRef = useRef(uid);
  uidRef.current = uid;
  const remoteRef = useRef<SavedRemote | null>(remote ?? null);
  if (remoteRef.current === null && uid !== null && isFirebaseConfigured) remoteRef.current = firestoreSavedRemote();
  const syncing = useRef(false);
  const again = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const syncNow = useCallback(function syncNow() {
    const u = uidRef.current;
    const r = remoteRef.current;
    if (u === null || r === null || pending.current !== null || !alive.current) return;
    // Never two at once: a trigger during a sync repeats it when it finishes.
    if (syncing.current) { again.current = true; return; }
    syncing.current = true;
    again.current = false;
    syncSaved(u, stateRef.current, { remote: r, isCurrent: () => uidRef.current === u })
      .then((merged) => {
        // A result for a uid that is no longer current is discarded.
        if (!alive.current || uidRef.current !== u) return;
        // Merged against the latest state, so local changes made during the sync are kept.
        const next = mergeSaved(stateRef.current, merged).merged;
        if (sameSaved(next, stateRef.current)) return;
        stateRef.current = next;
        setState(next);
      })
      .catch(() => {})
      .finally(() => {
        syncing.current = false;
        if (again.current) syncNow();
      });
  }, []);

  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Leaving a registered account (signing out or switching) empties the saved games on this device, so they never
  // reach the next session. Leaving an anonymous session keeps them, and they then merge into the account.
  // Runs before the sync below, so the new session starts from the empty state.
  const lastSession = useRef(session);
  useEffect(() => {
    if (session === null) return;
    const prev = lastSession.current;
    lastSession.current = session;
    if (prev === null || prev.anonymous || prev.uid === session.uid) return;
    if (pending.current !== null) {
      // Not loaded yet: the stored state and the queued actions belong to the previous account.
      pending.current = [{ kind: 'action', action: { type: 'replace', state: emptySaved() } }];
      return;
    }
    if (syncTimer.current !== null) { clearTimeout(syncTimer.current); syncTimer.current = null; }
    if (timer.current !== null) { clearTimeout(timer.current); timer.current = null; }
    const empty = emptySaved();
    stateRef.current = empty;
    setState(empty);
    saveSaved(storeRef.current, empty).catch(() => {});
  }, [session]);

  useEffect(() => {
    if (loaded && uid !== null) syncNow();
  }, [loaded, uid, syncNow]);

  const scheduleSync = useCallback(() => {
    if (syncTimer.current !== null) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => { syncTimer.current = null; syncNow(); }, SYNC_DEBOUNCE_MS);
  }, [syncNow]);
  useEffect(() => () => { if (syncTimer.current !== null) clearTimeout(syncTimer.current); }, []);

  /** Applies an operation to the latest state; returns whether the state changed. */
  const run = useCallback((op: Op): boolean => {
    // Before the stored state loads, the operation is queued (and shown optimistically) and its signal is decided at load.
    pending.current?.push(op);
    const prev = stateRef.current;
    const r = applyOp(prev, op);
    stateRef.current = r.next;
    setState(r.next);
    if (r.added && r.next !== prev && pending.current === null) record('save', r.added.genres);
    if (pending.current === null) scheduleSync();
    return r.next !== prev;
  }, [record, scheduleSync]);

  const act = useCallback((action: SavedAction) => run({ kind: 'action', action }), [run]);

  // Debounced save; skipped until the stored state is loaded so it is never overwritten by an empty one.
  const flush = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    saveSaved(storeRef.current, stateRef.current).catch(() => {});
  }, []);
  useEffect(() => {
    if (pending.current !== null) return;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DEBOUNCE_MS);
  }, [state, flush]);
  // The same sync path as the foreground trigger: never two at once, stale results discarded.
  const { onReconnect } = useNetwork();
  useEffect(() => onReconnect(syncNow), [onReconnect, syncNow]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') syncNow(); else flush(); });
    return () => { sub.remove(); flush(); };
  }, [flush, syncNow]);

  const toggle = useCallback((game: CatalogGame) => {
    const before: SavedGame | undefined = stateRef.current.games[String(game.appid)];
    const wasSaved = !!before && !before.deleted;
    run({ kind: 'toggle', game, now: now() });
    return {
      saved: !wasSaved,
      undo: () => {
        if (wasSaved && before) act({ type: 'restore', game: before, now: now() });
        else act({ type: 'unsave', appid: game.appid, now: now() });
      },
    };
  }, [run, act, now]);

  const save = useCallback((game: CatalogGame, folders?: string[]) => { run({ kind: 'save', game, folders, now: now() }); }, [run, now]);
  const unsave = useCallback((appid: number) => { act({ type: 'unsave', appid, now: now() }); }, [act, now]);
  const restore = useCallback((game: SavedGame) => { act({ type: 'restore', game, now: now() }); }, [act, now]);
  const setFolders = useCallback((appid: number, folders: string[]) => { act({ type: 'setFolders', appid, folders, now: now() }); }, [act, now]);
  const createFolder = useCallback((name: string): string | null => {
    const clean = normalizeFolderName(name);
    if (clean === null) return null;
    const existing = findFolderByName(stateRef.current, clean);
    if (existing) return existing.id;
    let id = newId();
    while (id === INTERESTED || stateRef.current.folders[id]) id = newId();
    act({ type: 'createFolder', id, name: clean, now: now() });
    return id;
  }, [act, now, newId]);
  const renameFolder = useCallback((id: string, name: string) => act({ type: 'renameFolder', id, name, now: now() }), [act, now]);
  const deleteFolder = useCallback((id: string) => { act({ type: 'deleteFolder', id, now: now() }); }, [act, now]);
  const emptyFolder = useCallback((id: string) => { act({ type: 'emptyFolder', id, now: now() }); }, [act, now]);
  const saveInterested = useCallback((game: CatalogGame) => { run({ kind: 'saveInterested', game, now: now() }); }, [run, now]);

  const unsaveInterested = useCallback((appid: number) => {
    const g = stateRef.current.games[String(appid)];
    if (!g || g.deleted || !g.folders.includes(INTERESTED)) return;
    const rest = g.folders.filter((f) => f !== INTERESTED);
    act(rest.length === 0 ? { type: 'unsave', appid, now: now() } : { type: 'setFolders', appid, folders: rest, now: now() });
  }, [act, now]);

  const value = useMemo<SavedApi>(() => ({
    state,
    loaded,
    isSaved: (appid) => isSaved(state, appid),
    toggle, save, unsave, restore, setFolders, createFolder, renameFolder, deleteFolder, emptyFolder, saveInterested, unsaveInterested,
  }), [state, loaded, toggle, save, unsave, restore, setFolders, createFolder, renameFolder, deleteFolder, emptyFolder, saveInterested, unsaveInterested]);

  return <SavedContext.Provider value={value}>{children}</SavedContext.Provider>;
}

export function useSaved(): SavedApi {
  const ctx = useContext(SavedContext);
  if (!ctx) throw new Error('useSaved must be used inside <SavedProvider>');
  return ctx;
}
