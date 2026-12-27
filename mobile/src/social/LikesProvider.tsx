import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CatalogGame } from '@shared/catalog';
import { useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { accountGate, isFullAccount } from '../auth/account';
import { useAccountDeleted, useReadySession } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';
import type { KeyValueStore } from '../data/catalogClient';
import { useCatalog } from '../data/CatalogDataProvider';
import { useProfile } from '../feed/ProfileProvider';
import { useCopy } from '../settings/SettingsProvider';
import { fingerprintOf, sameFingerprint } from '../sync/fingerprint';
import { CHECK_TIMEOUT_MS, withTimeout } from '../sync/lww';
import { useIdentity } from './IdentityProvider';
import { displayedLikes, emptyLikes, type LikesState, type Tombstone } from './likes';
import { firestoreLikesRemote, type LikesRemote } from './likesRemote';
import { clearLikes, loadLikes, saveLikes } from './likesStore';

export interface LikesApi {
  isLiked(appid: number): boolean;
  /** Catalog count adjusted with this device's own like (a game that is not in the catalog shows only yours). */
  count(game: { appid: number; likes?: number; offCatalog?: true }): number;
  /** Gates on the account, flips the like at once and writes it; a failed write rolls back. */
  toggle(game: CatalogGame): void;
}

/** Puts a like back as the server has it; drops the tombstone that its removal created (it starts at that like). */
function restoreLike(liked: Record<string, number>, unliked: Record<string, Tombstone>, key: string, at: number): void {
  liked[key] = at;
  if (unliked[key]?.likedAt === at) delete unliked[key];
}

export const LikesContext = createContext<LikesApi | null>(null);

/** Everything that belongs to one session; a new one replaces it on any session change, which orphans late results. */
interface Epoch {
  /** Registered account, or null (no state, nothing is written or pulled). */
  uid: string | null;
  loaded: boolean;
  /** What the server is known to have (appid -> likedAt). */
  server: Record<string, number>;
  /** Latest desired state per appid with a write pending. */
  want: Map<string, boolean>;
  busy: Set<string>;
  /** Games whose like signal was already recorded in this session. */
  recorded: Set<string>;
}

interface Props {
  children: ReactNode;
  store?: KeyValueStore;
  now?: () => number;
  /** Defaults to Firestore, created only when a registered session needs it. */
  remote?: LikesRemote;
}

export function LikesProvider({ children, store, now = Date.now, remote }: Props) {
  const session = useReadySession();
  const identity = useIdentity();
  const catalog = useCatalog();
  const { record } = useProfile();
  const { show } = useToast();
  const router = useRouter();
  const copy = useCopy();
  const uid = session && isFullAccount(session) ? session.uid : null;
  const [state, setState] = useState<LikesState>(emptyLikes);
  const stateRef = useRef(state);
  const epochRef = useRef<Epoch | null>(null);
  const storeRef = useRef<KeyValueStore>(store ?? AsyncStorage);
  const remoteRef = useRef<LikesRemote | null>(remote ?? null);
  const getRemote = () => (remoteRef.current ??= firestoreLikesRemote());
  // The latest of everything the async code below reads.
  const live = useRef({ session, identity, record, show, router, copy, now });
  live.current = { session, identity, record, show, router, copy, now };

  // The likes the catalog's counts include are those made before they were read. A catalog without likesAt never
  // read them (its counts include none of this device's likes), however new it is.
  const likesAtIso = catalog.status === 'ready' ? catalog.data.catalog.likesAt : undefined;
  const likesAtMs = likesAtIso !== undefined ? Date.parse(likesAtIso) || 0 : 0;
  const likesAtRef = useRef(likesAtMs);
  likesAtRef.current = likesAtMs;

  const commit = useCallback((epoch: Epoch, next: LikesState) => {
    stateRef.current = next;
    setState(next);
    if (epoch.uid !== null) saveLikes(storeRef.current, epoch.uid, next).catch(() => {});
  }, []);

  // A session change starts over: the new uid's stored state first (fast start), then the server's.
  useEffect(() => {
    const epoch: Epoch = { uid, loaded: false, server: {}, want: new Map(), busy: new Set(), recorded: new Set() };
    epochRef.current = epoch;
    stateRef.current = emptyLikes();
    setState(stateRef.current);
    if (uid === null) {
      epoch.loaded = true;
      return () => { if (epochRef.current === epoch) epochRef.current = null; };
    }
    loadLikes(storeRef.current, uid)
      .catch(emptyLikes)
      .then(async (stored) => {
        if (epochRef.current !== epoch) return;
        epoch.server = { ...stored.liked };
        epoch.loaded = true;
        stateRef.current = stored;
        setState(stored);
        // The list is only read when it is not the one stored here (or there is no answer).
        const server = await withTimeout(getRemote().check(uid), CHECK_TIMEOUT_MS).catch(() => null);
        if (epochRef.current !== epoch || (server && sameFingerprint(server, fingerprintOf(stored.liked)))) return;
        return getRemote().pull(uid).then((pulled) => {
          if (epochRef.current !== epoch) return;
          const cur = stateRef.current;
          // What this device is still writing wins over the pulled value for that game.
          const pending = (k: string) => epoch.want.has(k) || epoch.busy.has(k);
          const liked: Record<string, number> = {};
          for (const [k, at] of Object.entries(pulled)) if (!pending(k)) liked[k] = at;
          for (const [k, at] of Object.entries(cur.liked)) if (pending(k)) liked[k] = at;
          epoch.server = { ...pulled };
          commit(epoch, { liked, unliked: cur.unliked });
        });
      })
      .catch(() => {}); // the stored state stays; the next session start pulls again
    return () => { if (epochRef.current === epoch) epochRef.current = null; };
  }, [uid, commit]);

  useAccountDeleted(useCallback((gone) => { clearLikes(storeRef.current, gone).catch(() => {}); }, []));

  /** Sends the desired state of one game when it differs from the server's; one write at a time per game. */
  const flush = useCallback(function flush(epoch: Epoch, key: string) {
    const target = epoch.want.get(key);
    if (target === undefined || epoch.busy.has(key) || epoch.uid === null) return;
    if (target === (key in epoch.server)) { epoch.want.delete(key); return; }
    epoch.busy.add(key);
    const u = epoch.uid;
    const appid = Number(key);
    const at = stateRef.current.liked[key] ?? live.current.now();
    const write = target ? getRemote().like(u, appid, at) : getRemote().unlike(u, appid);
    write.then(
      () => {
        if (epochRef.current !== epoch) return;
        if (target) epoch.server[key] = at; else delete epoch.server[key];
        epoch.busy.delete(key);
        flush(epoch, key);
      },
      () => {
        if (epochRef.current !== epoch) return;
        epoch.busy.delete(key);
        epoch.want.delete(key);
        const cur = stateRef.current;
        const liked = { ...cur.liked };
        const unliked = { ...cur.unliked };
        if (key in epoch.server) restoreLike(liked, unliked, key, epoch.server[key]); else delete liked[key];
        commit(epoch, { liked, unliked });
        live.current.show(live.current.copy.likeFailed);
      },
    );
  }, [commit]);

  const toggle = useCallback((game: CatalogGame) => {
    const epoch = epochRef.current;
    const { session: s, identity: id, show: toast, router: r, copy: c } = live.current;
    if (!epoch) return;
    if (accountGate(s) !== 'ok' || id.status === 'none') {
      const notice = accountGate(s) === 'verify' ? c.likeNeedsVerify : c.likeNeedsAccount;
      toast(notice, { label: c.settings, onPress: () => r.push('/settings') });
      return;
    }
    const apply = () => {
      // The session may have changed while the username dialog was open.
      if (epochRef.current !== epoch || !epoch.loaded) return;
      const key = String(game.appid);
      const cur = stateRef.current;
      const liked = { ...cur.liked };
      const unliked = { ...cur.unliked };
      const wasLiked = key in liked;
      if (wasLiked) {
        const at = live.current.now();
        const prior = unliked[key];
        // An earlier tombstone that still covers the catalog in use keeps describing the like that catalog counts.
        const g = likesAtRef.current;
        unliked[key] = prior && prior.likedAt <= g && g < prior.unlikedAt
          ? { likedAt: prior.likedAt, unlikedAt: at }
          : { likedAt: liked[key], unlikedAt: at };
        delete liked[key];
      } else {
        // The write that removed it may not have reached the server yet: then the like goes back as it was.
        if (key in epoch.server) restoreLike(liked, unliked, key, epoch.server[key]);
        else liked[key] = live.current.now();
        if (!epoch.recorded.has(key)) {
          epoch.recorded.add(key);
          live.current.record('like', game.genres);
        }
      }
      commit(epoch, { liked, unliked });
      epoch.want.set(key, !wasLiked);
      flush(epoch, key);
    };
    if (id.username !== null) { apply(); return; }
    id.requireUsername().then((name) => { if (name !== null) apply(); }, () => {});
  }, [commit, flush]);

  // A tombstone from before the catalog's counts were read has nothing left to correct.
  useEffect(() => {
    const epoch = epochRef.current;
    if (!epoch || !epoch.loaded || epoch.uid === null) return;
    const cur = stateRef.current;
    const keep = Object.entries(cur.unliked).filter(([, t]) => t.unlikedAt > likesAtMs);
    if (keep.length === Object.keys(cur.unliked).length) return;
    commit(epoch, { liked: cur.liked, unliked: Object.fromEntries(keep) });
  }, [state, likesAtMs, commit]);
  const api = useMemo<LikesApi>(() => ({
    isLiked: (appid) => String(appid) in state.liked,
    count: (g) => g.offCatalog ? (String(g.appid) in state.liked ? 1 : 0) : displayedLikes(g.likes ?? 0, g.appid, state, likesAtMs),
    toggle,
  }), [state, likesAtMs, toggle]);

  return <LikesContext.Provider value={api}>{children}</LikesContext.Provider>;
}

export function useLikes(): LikesApi {
  const ctx = useContext(LikesContext);
  if (!ctx) throw new Error('useLikes must be used inside <LikesProvider>');
  return ctx;
}
