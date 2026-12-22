import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CatalogGame, PriceEntry } from '@shared/catalog';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useNetwork } from '../net/NetworkProvider';
import type { KeyValueStore } from '../data/catalogClient';
import { useBeforeSignOut, useReadySession } from '../auth/AuthProvider';
import { useProfile } from '../feed/ProfileProvider';
import { isFirebaseConfigured } from '../firebase/config';
import { createKnownStore } from '../sync/known';
import { useRemoteSync } from '../sync/useRemoteSync';
import { cartCount, cartReducer, mergeCarts, sameCart, visibleItems, type CartItem, type CartState } from './cart';
import { firestoreCartRemote, type CartRemote } from './cartRemote';
import { syncCart } from './cartSync';
import { loadCart, saveCart } from './cartStore';

const SAVE_DEBOUNCE_MS = 500;

interface CartContextValue {
  items: CartItem[];
  count: number;
  has(appid: number): boolean;
  add(game: CatalogGame, price: PriceEntry | undefined, currency: string): void;
  remove(appid: number): void;
  toggle(game: CatalogGame, price: PriceEntry | undefined, currency: string): void;
  markCarried(appid: number): void;
  state: CartState;
  replace(state: CartState): void;
}

const CartContext = createContext<CartContextValue | null>(null);

type Op =
  | { kind: 'add' | 'toggle'; game: CatalogGame; price: PriceEntry | undefined; currency: string; now: number }
  | { kind: 'remove' | 'markCarried'; appid: number; now: number }
  | { kind: 'replace'; state: CartState };

function isPresent(s: CartState, appid: number): boolean {
  const i = s[String(appid)];
  return !!i && !i.deleted;
}

/** Applies an operation to a state; `added` is the game when the operation effectively added it. */
function applyOp(s: CartState, op: Op): { next: CartState; added: CatalogGame | null } {
  switch (op.kind) {
    case 'add':
    case 'toggle': {
      if (op.kind === 'toggle' && isPresent(s, op.game.appid)) return { next: cartReducer(s, { type: 'remove', appid: op.game.appid, now: op.now }), added: null };
      if (isPresent(s, op.game.appid)) return { next: s, added: null };
      return { next: cartReducer(s, { type: 'add', game: op.game, price: op.price, currency: op.currency, now: op.now }), added: op.game };
    }
    case 'remove': return { next: cartReducer(s, { type: 'remove', appid: op.appid, now: op.now }), added: null };
    case 'markCarried': return { next: cartReducer(s, { type: 'markCarried', appid: op.appid, now: op.now }), added: null };
    case 'replace': return { next: cartReducer(s, { type: 'replace', state: op.state }), added: null };
  }
}

interface Props {
  children: ReactNode;
  store?: KeyValueStore;
  now?: () => number;
  /** Defaults to Firestore, created only when Firebase is configured and a session is ready. */
  remote?: CartRemote;
}

export function CartProvider({ children, store, now = Date.now, remote }: Props) {
  const { record } = useProfile();
  const session = useReadySession();
  const uid = session?.uid ?? null;
  const storeRef = useRef<KeyValueStore>(store ?? AsyncStorage);
  const [state, setState] = useState<CartState>({});
  const [loaded, setLoaded] = useState(false);
  // Actions made before the stored cart has loaded are replayed on top of it.
  const pending = useRef<Op[] | null>([]);
  // Synchronous mirror of the state, so an add can tell whether it is effective.
  const stateRef = useRef<CartState>(state);

  useEffect(() => {
    let cancelled = false;
    loadCart(storeRef.current)
      .catch((): CartState => ({}))
      .then((loaded) => {
        if (cancelled) return;
        const ops = pending.current ?? [];
        pending.current = null;
        // Each queued operation is resolved against the stored cart, so only effective adds record a signal.
        let next = loaded;
        for (const op of ops) {
          const r = applyOp(next, op);
          next = r.next;
          if (r.added) record('cart', r.added.genres);
        }
        stateRef.current = next;
        setState(next);
        setLoaded(true);
      });
    return () => { cancelled = true; };
    // Runs once, on mount; `record` only reports.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // --- Sync with the remote cart (only with a ready session and a remote) ---
  const remoteRef = useRef<CartRemote | null>(remote ?? null);
  if (remoteRef.current === null && uid !== null && isFirebaseConfigured) remoteRef.current = firestoreCartRemote();
  const [known] = useState(() => createKnownStore(storeRef.current, 'cart:known:v1'));
  const { syncNow, schedule: scheduleSync, cancel: cancelSync, flush: flushSync } = useRemoteSync<CartState>({
    uid,
    ready: () => pending.current === null,
    read: () => stateRef.current,
    write: (next) => { stateRef.current = next; setState(next); },
    sync: (u, local, isCurrent) => (remoteRef.current === null ? null : syncCart(u, local, { remote: remoteRef.current, known, isCurrent })),
    merge: (local, merged) => mergeCarts(local, merged).merged,
    same: sameCart,
  });
  useBeforeSignOut(flushSync);

  // Leaving a registered account (signing out or switching) empties the cart on this device, so its items never
  // reach the next session. Leaving an anonymous session keeps the cart, which then merges into the account.
  // Runs before the sync below, so the new session starts from the empty cart.
  const lastSession = useRef(session);
  useEffect(() => {
    if (session === null) return;
    const prev = lastSession.current;
    lastSession.current = session;
    if (prev === null || prev.anonymous || prev.uid === session.uid) return;
    void known.clear();
    if (pending.current !== null) {
      // Not loaded yet: the stored cart and the queued actions belong to the previous account.
      pending.current = [{ kind: 'replace', state: {} }];
      return;
    }
    cancelSync();
    if (timer.current !== null) { clearTimeout(timer.current); timer.current = null; }
    stateRef.current = {};
    setState({});
    saveCart(storeRef.current, {}).catch(() => {});
  }, [session, cancelSync, known]);

  useEffect(() => {
    if (loaded && uid !== null) syncNow();
  }, [loaded, uid, syncNow]);

  const run = useCallback((op: Op) => {
    // Before the stored cart loads, the operation is queued (and shown optimistically) and its signal is decided at load.
    pending.current?.push(op);
    const r = applyOp(stateRef.current, op);
    stateRef.current = r.next;
    setState(r.next);
    if (r.added && pending.current === null) record('cart', r.added.genres);
    if (pending.current === null) scheduleSync();
  }, [record, scheduleSync]);

  // Debounced save; skipped until the stored cart is loaded so it is never overwritten by an empty one.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    saveCart(storeRef.current, stateRef.current).catch(() => {});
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

  const add = useCallback((game: CatalogGame, price: PriceEntry | undefined, currency: string) => run({ kind: 'add', game, price, currency, now: now() }), [run, now]);
  const remove = useCallback((appid: number) => run({ kind: 'remove', appid, now: now() }), [run, now]);
  const toggle = useCallback((game: CatalogGame, price: PriceEntry | undefined, currency: string) => run({ kind: 'toggle', game, price, currency, now: now() }), [run, now]);
  const markCarried = useCallback((appid: number) => run({ kind: 'markCarried', appid, now: now() }), [run, now]);
  const replace = useCallback((st: CartState) => run({ kind: 'replace', state: st }), [run]);

  const value = useMemo<CartContextValue>(() => ({
    items: visibleItems(state),
    count: cartCount(state),
    has: (appid) => { const i = state[String(appid)]; return !!i && !i.deleted; },
    add, remove, toggle, markCarried, state, replace,
  }), [state, add, remove, toggle, markCarried, replace]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside <CartProvider>');
  return ctx;
}
