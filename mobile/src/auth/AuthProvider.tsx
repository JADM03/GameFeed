import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { KeyValueStore } from '../data/catalogClient';
import { useAppActive } from '../feed/useAppActive';
import { isFirebaseConfigured } from '../firebase/config';
import { withTimeout } from '../sync/lww';
import { firestoreAccountEraser, type AccountEraser } from './accountEraser';
import { AuthError, firebaseAuthService, type AuthService, type AuthUser } from './authService';

type AuthState = { status: 'starting' } | { status: 'offline' } | { status: 'ready'; user: AuthUser };

export type AuthApi = AuthState & {
  register(email: string, password: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  /** Saves what is still pending first; rejects with PendingChangesError, still signed in, when it cannot. `force` skips that. */
  signOut(opts?: { force?: boolean }): Promise<void>;
  refreshToken(): Promise<void>;
  resetPassword(email: string): Promise<void>;
  sendVerification(): Promise<void>;
  reloadUser(): Promise<void>;
  retry(): void;
  /** 'running' while the account is being deleted; 'unfinished' when a deletion of this account stopped halfway. */
  deletion: 'none' | 'running' | 'unfinished';
  /**
   * Erases everything the account has and then the account. Rejects with wrong-credentials before touching anything;
   * any other failure leaves it 'unfinished', and calling it again carries on.
   */
  deleteAccount(password: string, onProgress?: (done: number, total: number) => void): Promise<void>;
};

/** Some changes could not be saved in the account, so signing out now would lose them. */
export class PendingChangesError extends Error {}

/** Longest wait for the pending changes when signing out. */
const SIGN_OUT_SYNC_MS = 5000;

type Task = () => Promise<void>;
const BeforeSignOutContext = createContext<Set<Task> | null>(null);
type DeletedTask = (uid: string) => void;
const DeletedContext = createContext<Set<DeletedTask> | null>(null);

/** Where this device notes the account whose deletion has started and not finished. */
const DELETING_KEY = 'deletingAccount';

/** Runs `task` before the session closes; signing out stops when it rejects. Does nothing without an AuthProvider. */
export function useBeforeSignOut(task: Task): void {
  const tasks = useContext(BeforeSignOutContext);
  useEffect(() => {
    if (!tasks) return;
    tasks.add(task);
    return () => { tasks.delete(task); };
  }, [tasks, task]);
}

/** Runs `task` once an account is deleted, to forget what this device kept of it. Does nothing without an AuthProvider. */
export function useAccountDeleted(task: DeletedTask): void {
  const tasks = useContext(DeletedContext);
  useEffect(() => {
    if (!tasks) return;
    tasks.add(task);
    return () => { tasks.delete(task); };
  }, [tasks, task]);
}

const AuthContext = createContext<AuthApi | null>(null);

interface Props {
  /** Defaults to the real Firebase adapter, created lazily and only when no service is passed. */
  service?: AuthService;
  /** Defaults to isFirebaseConfigured. When false (and no service) the app stays offline. */
  enabled?: boolean;
  /** Defaults to Firestore, created when an account is deleted. */
  eraser?: AccountEraser;
  store?: KeyValueStore;
  children: ReactNode;
}

export function AuthProvider({ service, enabled = isFirebaseConfigured, eraser, store = AsyncStorage, children }: Props) {
  const usable = enabled || service !== undefined;
  const [state, setState] = useState<AuthState>({ status: usable ? 'starting' : 'offline' });
  const svcRef = useRef<AuthService | null>(null);
  if (usable && svcRef.current === null) svcRef.current = service ?? firebaseAuthService();
  const svc = usable ? svcRef.current : null;
  const userRef = useRef<AuthUser | null>(null);
  const [beforeSignOut] = useState(() => new Set<Task>());
  const [onDeleted] = useState(() => new Set<DeletedTask>());
  const [deleting, setDeleting] = useState(false);
  const [unfinishedUid, setUnfinishedUid] = useState<string | null>(null);
  const active = useAppActive();
  const wasActive = useRef(active);

  const startAnonymous = useCallback(async () => {
    if (!svc) return;
    try {
      await svc.signInAnonymously();
    } catch {
      if (userRef.current === null) setState({ status: 'offline' });
    }
  }, [svc]);

  useEffect(() => {
    if (!svc) return;
    return svc.onChange((user) => {
      userRef.current = user;
      if (user) setState({ status: 'ready', user });
      else void startAnonymous();
    });
  }, [svc, startAnonymous]);

  const status = state.status;
  const retry = useCallback(() => {
    // Only when there is no current user: signing in anonymously would replace a registered session.
    if (!svc || status !== 'offline' || userRef.current !== null) return;
    setState({ status: 'starting' });
    void startAnonymous();
  }, [svc, status, startAnonymous]);

  // Coming back to the foreground while offline tries again.
  useEffect(() => {
    if (active && !wasActive.current && status === 'offline') retry();
    wasActive.current = active;
  }, [active, status, retry]);

  // Coming back to the foreground, an account that is still waiting for its email to be verified is checked again, so
  // the app notices the verification wherever it is.
  const awaitingVerification = state.status === 'ready' && !state.user.anonymous && !state.user.emailVerified;
  const wasActiveVerify = useRef(active);
  useEffect(() => {
    const returned = active && !wasActiveVerify.current;
    wasActiveVerify.current = active;
    if (returned && awaitingVerification && svc) void svc.reloadUser().catch(() => {});
  }, [active, awaitingVerification, svc]);

  useEffect(() => {
    let live = true;
    store.getItem(DELETING_KEY).then((uid) => { if (live) setUnfinishedUid(uid); }, () => {});
    return () => { live = false; };
  }, [store]);

  const deleteAccount = useCallback(async (password: string, onProgress?: (done: number, total: number) => void) => {
    const uid = userRef.current?.uid;
    if (!svc || uid === undefined) throw new AuthError('network');
    await svc.reauthenticate(password);
    await store.setItem(DELETING_KEY, uid).catch(() => {});
    setUnfinishedUid(uid);
    // While it runs nobody sees a session (see useReadySession), so nothing is synced back into the account.
    setDeleting(true);
    try {
      await (eraser ?? firestoreAccountEraser()).erase(uid, onProgress);
      await svc.deleteUser(password);
      // Until the new anonymous session is ready there is none: the deleted one must not be seen again.
      setState((s) => (s.status === 'ready' && s.user.uid === uid ? { status: 'starting' } : s));
      onDeleted.forEach((task) => task(uid));
      await store.removeItem(DELETING_KEY).catch(() => {});
      setUnfinishedUid(null);
    } finally {
      setDeleting(false);
    }
  }, [svc, store, eraser, onDeleted]);

  const userUid = state.status === 'ready' ? state.user.uid : null;
  const deletion = deleting ? 'running' : userUid !== null && userUid === unfinishedUid ? 'unfinished' : 'none';

  const api = useMemo<AuthApi>(() => {
    const need = (): AuthService => {
      if (!svc) throw new AuthError('network');
      return svc;
    };
    return {
      ...state,
      register: async (email, password) => need().linkEmail(email, password),
      signIn: async (email, password) => need().signInEmail(email, password),
      signOut: async (opts) => {
        const service = need();
        if (!opts?.force) {
          try {
            await withTimeout(Promise.all([...beforeSignOut].map((task) => task())), SIGN_OUT_SYNC_MS);
          } catch {
            throw new PendingChangesError();
          }
        }
        await service.signOut();
      },
      refreshToken: async () => need().refreshToken(),
      resetPassword: async (email) => need().sendPasswordReset(email),
      sendVerification: async () => need().sendVerification(),
      reloadUser: async () => need().reloadUser(),
      retry,
      deletion,
      deleteAccount,
    };
  }, [state, svc, retry, beforeSignOut, deletion, deleteAccount]);

  return (
    <AuthContext.Provider value={api}>
      <BeforeSignOutContext.Provider value={beforeSignOut}>
        <DeletedContext.Provider value={onDeleted}>{children}</DeletedContext.Provider>
      </BeforeSignOutContext.Provider>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthApi {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** The uid of the current session, or null when none is ready or there is no AuthProvider (nothing syncs then). */
export function useReadyUid(): string | null {
  return useReadySession()?.uid ?? null;
}

/**
 * The current session's uid, whether it is anonymous and whether its email is verified, or null like useReadyUid (and
 * while the account is being deleted).
 */
export function useReadySession(): { uid: string; anonymous: boolean; verified: boolean } | null {
  const auth = useContext(AuthContext);
  const user = auth?.status === 'ready' && auth.deletion !== 'running' ? auth.user : null;
  const uid = user?.uid ?? null;
  const anonymous = user?.anonymous ?? false;
  const verified = user?.emailVerified ?? false;
  return useMemo(() => (uid === null ? null : { uid, anonymous, verified }), [uid, anonymous, verified]);
}
