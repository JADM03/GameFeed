import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isFullAccount } from '../auth/account';
import { useAuth, useReadySession } from '../auth/AuthProvider';
import { useAppActive } from '../feed/useAppActive';
import { AuthError } from '../auth/authService';
import { UsernamePrompt } from '../components/UsernamePrompt';
import { useCopy } from '../settings/SettingsProvider';
import { firestoreIdentityRemote, type IdentityRemote } from './identityRemote';
import { normalizeUsername, UsernameFormatError, UsernameTakenError, usernameProblem } from './username';

export interface Identity {
  /** 'none' for anonymous (or no) sessions, 'loading' while the profile is read, 'ready' once the name is known. */
  status: 'none' | 'loading' | 'ready';
  username: string | null;
  /** The current name, or opens the username dialog and resolves the chosen one (null if cancelled or not registered). */
  requireUsername(): Promise<string | null>;
  /** Reserves the first name or renames; rejects with UsernameTakenError / UsernameFormatError. */
  rename(name: string): Promise<void>;
  /** Links the anonymous account to the email and reserves the name. Rejects before linking when the name is unusable. */
  register(email: string, password: string, username: string): Promise<void>;
  isAvailable(name: string): Promise<boolean>;
}

const IdentityContext = createContext<Identity | null>(null);

type State = { status: 'none' | 'loading' | 'ready'; username: string | null };
interface Pending { promise: Promise<string | null>; resolve(name: string | null): void }

export function IdentityProvider({ remote, children }: { remote?: IdentityRemote; children: ReactNode }) {
  const copy = useCopy();
  const auth = useAuth();
  const session = useReadySession();
  const remoteRef = useRef<IdentityRemote | null>(remote ?? null);
  const getRemote = useCallback(() => (remoteRef.current ??= firestoreIdentityRemote()), []);
  const uid = session && isFullAccount(session) ? session.uid : null;
  const [state, setState] = useState<State>({ status: 'none', username: null });
  const [prompting, setPrompting] = useState(false);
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
  // The uid whose state register() sets itself: its sign-in change must not trigger a profile read that could race with the reservation.
  const ownState = useRef<string | null>(null);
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
    if (uid && ownState.current === uid) return;
    ownState.current = null;
    epoch.current += 1;
    closePrompt(null);
    if (!uid) { setState({ status: 'none', username: null }); return; }
    setState({ status: 'loading', username: null });
    const started = epoch.current;
    let live = true;
    loadFailed.current = false;
    getRemote().loadProfile(uid).then(
      (profile) => { if (live && epoch.current === started) setState({ status: 'ready', username: profile?.username ?? null }); },
      () => { if (live && epoch.current === started) loadFailed.current = true; }, // stays 'loading' until retried: better than claiming the account has no name
    );
    return () => { live = false; };
  }, [uid, attempt, getRemote, closePrompt]);

  const isAvailable = useCallback((name: string) => getRemote().isAvailable(name), [getRemote]);

  const rename = useCallback(async (raw: string) => {
    const name = normalizeUsername(raw);
    const problem = usernameProblem(name);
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
    if (s.status !== 'ready') return null;
    return s.username ?? openPrompt();
  }, [openPrompt]);

  const register = useCallback(async (email: string, password: string, raw: string) => {
    const name = normalizeUsername(raw);
    const problem = usernameProblem(name);
    if (problem) throw new UsernameFormatError(problem);
    if (!(await getRemote().isAvailable(name))) throw new UsernameTakenError();
    const who = sessionUid.current;
    if (!who) throw new AuthError('network');
    ownState.current = who;
    try {
      await authRef.current.register(email, password);
      // From here on the account exists: anything that goes wrong leaves it without a name, to be chosen later.
      try {
        await authRef.current.refreshToken();
        await getRemote().reserve(who, name);
        if (sessionUid.current === who) setState({ status: 'ready', username: name });
      } catch (e) {
        if (sessionUid.current !== who) return;
        setState({ status: 'ready', username: null });
        if (e instanceof UsernameTakenError) void openPrompt();
      }
    } catch (e) {
      ownState.current = null;
      throw e;
    }
  }, [getRemote, openPrompt]);

  const api = useMemo<Identity>(
    () => ({ ...state, requireUsername, rename, register, isAvailable }),
    [state, requireUsername, rename, register, isAvailable],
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
