import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isFullAccount } from '../auth/account';
import { useAccountDeleted, useAuth, useReadySession } from '../auth/AuthProvider';
import { AuthError } from '../auth/authService';
import { useToast } from '../components/Toast';
import { UsernamePrompt } from '../components/UsernamePrompt';
import type { KeyValueStore } from '../data/catalogClient';
import { useAppActive } from '../feed/useAppActive';
import { useCopy } from '../settings/SettingsProvider';
import { firestoreIdentityRemote, type IdentityRemote } from './identityRemote';
import { newUsernameProblem, normalizeUsername, UsernameFormatError, UsernameTakenError } from './username';

export interface Identity {
  /** 'none' for anonymous (or no) sessions, 'loading' while the profile is read, 'ready' once the name is known. */
  status: 'none' | 'loading' | 'ready';
  username: string | null;
  /** The name chosen at registration that this device holds until the account's email is verified; null otherwise. */
  pendingUsername: string | null;
  /**
   * The current name, or opens the username dialog and resolves the chosen one (null if cancelled or not registered).
   * While the profile loads it says so and resolves null; if the read had failed, it is tried again.
   */
  requireUsername(): Promise<string | null>;
  /** Reserves the first name or renames; rejects with UsernameTakenError / UsernameFormatError. */
  rename(name: string): Promise<void>;
  /**
   * Links the anonymous account to the email. The name is held on this device until the email is verified (see
   * `pendingUsername`). Rejects before linking when the name is unusable.
   */
  register(email: string, password: string, username: string): Promise<void>;
  isAvailable(name: string): Promise<boolean>;
}

const IdentityContext = createContext<Identity | null>(null);

type State = { status: 'none' | 'loading' | 'ready'; username: string | null };
interface Pending { promise: Promise<string | null>; resolve(name: string | null): void }

const pendingKey = (uid: string) => `pendingUsername:${uid}`;

export function IdentityProvider({ remote, store, children }: { remote?: IdentityRemote; store?: KeyValueStore; children: ReactNode }) {
  const copy = useCopy();
  const { show } = useToast();
  const live = useRef({ copy, show });
  live.current = { copy, show };
  const auth = useAuth();
  const session = useReadySession();
  const remoteRef = useRef<IdentityRemote | null>(remote ?? null);
  const getRemote = useCallback(() => (remoteRef.current ??= firestoreIdentityRemote()), []);
  const storeRef = useRef<KeyValueStore>(store ?? AsyncStorage);
  const uid = session && isFullAccount(session) ? session.uid : null;
  const [state, setState] = useState<State>({ status: 'none', username: null });
  const [prompting, setPrompting] = useState(false);
  // The name held for a registered account whose email is not verified yet (shown in Settings).
  const waiting = session !== null && !session.anonymous && !session.verified;
  const waitingUid = waiting ? session.uid : null;
  const [held, setHeld] = useState<string | null>(null);
  // Bumped by register(), so a read that started before the write cannot hide the name it just stored.
  const heldWrites = useRef(0);
  useEffect(() => {
    if (waitingUid === null) { setHeld(null); return; }
    const started = heldWrites.current;
    let live = true;
    storeRef.current.getItem(pendingKey(waitingUid)).catch(() => null).then((name) => {
      if (live && heldWrites.current === started) setHeld(name);
    });
    return () => { live = false; };
  }, [waitingUid]);
  const pending = useRef<Pending | null>(null);
  // A failed profile read is retried when the app is active (and online) again.
  const active = useAppActive();
  const loadFailed = useRef(false);
  const wasActive = useRef(active);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (active && !wasActive.current && loadFailed.current) setAttempt((n) => n + 1);
    wasActive.current = active;
  }, [active]);
  // Counts local writes so a profile read that started earlier cannot overwrite them.
  const epoch = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const uidRef = useRef(uid);
  uidRef.current = uid;
  const sessionUid = useRef(session?.uid ?? null);
  sessionUid.current = session?.uid ?? null;
  const authRef = useRef(auth);
  authRef.current = auth;

  const closePrompt = useCallback((name: string | null) => {
    const p = pending.current;
    pending.current = null;
    setPrompting(false);
    p?.resolve(name);
  }, []);

  useEffect(() => {
    epoch.current += 1;
    closePrompt(null);
    if (!uid) { setState({ status: 'none', username: null }); return; }
    setState({ status: 'loading', username: null });
    const started = epoch.current;
    let live = true;
    loadFailed.current = false;
    const settle = async (profile: { username: string } | null): Promise<string | null> => {
      // A name chosen at registration is reserved now that the email is verified, then forgotten either way.
      const kv = storeRef.current;
      const wanted = await kv.getItem(pendingKey(uid)).catch(() => null);
      if (wanted === null) return profile?.username ?? null;
      if (profile?.username) { await kv.removeItem(pendingKey(uid)).catch(() => {}); return profile.username; }
      let name: string | null = null;
      try {
        await getRemote().reserve(uid, wanted);
        name = wanted;
      } catch (e) {
        // A refusal (taken, invalid) drops the name; anything else keeps it for the next attempt.
        if (!(e instanceof UsernameTakenError) && !(e instanceof UsernameFormatError)) throw e;
      }
      await kv.removeItem(pendingKey(uid)).catch(() => {});
      return name;
    };
    getRemote().loadProfile(uid).then(settle).then(
      (username) => { if (live && epoch.current === started) setState({ status: 'ready', username }); },
      // Stays 'loading' until retried: better than claiming the account has no name.
      () => { if (live && epoch.current === started) loadFailed.current = true; },
    );
    return () => { live = false; };
  }, [uid, attempt, getRemote, closePrompt]);

  useAccountDeleted(useCallback((gone) => { storeRef.current.removeItem(pendingKey(gone)).catch(() => {}); }, []));

  const isAvailable = useCallback((name: string) => getRemote().isAvailable(name), [getRemote]);

  const rename = useCallback(async (raw: string) => {
    const name = normalizeUsername(raw);
    const problem = newUsernameProblem(name);
    if (problem) throw new UsernameFormatError(problem);
    const who = uidRef.current;
    if (!who) throw new AuthError('unknown');
    const from = stateRef.current.username;
    if (from === name) return;
    if (from === null) await getRemote().reserve(who, name);
    else await getRemote().rename(who, from, name);
    if (uidRef.current !== who) return;
    epoch.current += 1;
    setState({ status: 'ready', username: name });
  }, [getRemote]);

  const openPrompt = useCallback((): Promise<string | null> => {
    if (pending.current) return pending.current.promise;
    let resolve!: (name: string | null) => void;
    const promise = new Promise<string | null>((r) => { resolve = r; });
    pending.current = { promise, resolve };
    setPrompting(true);
    return promise;
  }, []);

  const requireUsername = useCallback(async () => {
    const s = stateRef.current;
    if (s.status === 'loading') {
      live.current.show(live.current.copy.profileLoading);
      if (loadFailed.current) setAttempt((n) => n + 1);
      return null;
    }
    if (s.status !== 'ready') return null;
    return s.username ?? openPrompt();
  }, [openPrompt]);

  const register = useCallback(async (email: string, password: string, raw: string) => {
    const name = normalizeUsername(raw);
    const problem = newUsernameProblem(name);
    if (problem) throw new UsernameFormatError(problem);
    if (!(await getRemote().isAvailable(name))) throw new UsernameTakenError();
    const who = sessionUid.current;
    if (!who) throw new AuthError('network');
    await authRef.current.register(email, password);
    // The rules only accept the name from a verified email: it waits on the device until then.
    await storeRef.current.setItem(pendingKey(who), name).catch(() => {});
    heldWrites.current += 1;
    setHeld(name);
  }, [getRemote]);

  const api = useMemo<Identity>(
    () => ({ ...state, pendingUsername: waitingUid === null ? null : held, requireUsername, rename, register, isAvailable }),
    [state, waitingUid, held, requireUsername, rename, register, isAvailable],
  );

  return (
    <IdentityContext.Provider value={api}>
      {children}
      <UsernamePrompt
        visible={prompting}
        title={copy.chooseUsername}
        isAvailable={isAvailable}
        onSubmit={async (name) => { await rename(name); closePrompt(name); }}
        onCancel={() => closePrompt(null)}
      />
    </IdentityContext.Provider>
  );
}

export function useIdentity(): Identity {
  const ctx = useContext(IdentityContext);
  if (!ctx) throw new Error('useIdentity must be used inside IdentityProvider');
  return ctx;
}
