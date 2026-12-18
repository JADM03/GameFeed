import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAppActive } from '../feed/useAppActive';
import { isFirebaseConfigured } from '../firebase/config';
import { AuthError, firebaseAuthService, type AuthService, type AuthUser } from './authService';

export type AuthState = { status: 'starting' } | { status: 'offline' } | { status: 'ready'; user: AuthUser };

export type AuthApi = AuthState & {
  register(email: string, password: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  refreshToken(): Promise<void>;
  resetPassword(email: string): Promise<void>;
  sendVerification(): Promise<void>;
  reloadUser(): Promise<void>;
  retry(): void;
};

const AuthContext = createContext<AuthApi | null>(null);

interface Props {
  /** Defaults to the real Firebase adapter, created lazily and only when no service is passed. */
  service?: AuthService;
  /** Defaults to isFirebaseConfigured. When false (and no service) the app stays offline. */
  enabled?: boolean;
  children: ReactNode;
}

export function AuthProvider({ service, enabled = isFirebaseConfigured, children }: Props) {
  const usable = enabled || service !== undefined;
  const [state, setState] = useState<AuthState>({ status: usable ? 'starting' : 'offline' });
  const svcRef = useRef<AuthService | null>(null);
  if (usable && svcRef.current === null) svcRef.current = service ?? firebaseAuthService();
  const svc = usable ? svcRef.current : null;
  const userRef = useRef<AuthUser | null>(null);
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

  const api = useMemo<AuthApi>(() => {
    const need = (): AuthService => {
      if (!svc) throw new AuthError('network');
      return svc;
    };
    return {
      ...state,
      register: async (email, password) => need().linkEmail(email, password),
      signIn: async (email, password) => need().signInEmail(email, password),
      signOut: async () => need().signOut(),
      refreshToken: async () => need().refreshToken(),
      resetPassword: async (email) => need().sendPasswordReset(email),
      sendVerification: async () => need().sendVerification(),
      reloadUser: async () => need().reloadUser(),
      retry,
    };
  }, [state, svc, retry]);

  return <AuthContext.Provider value={api}>{children}</AuthContext.Provider>;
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

/** The current session's uid, whether it is anonymous and whether its email is verified, or null like useReadyUid. */
export function useReadySession(): { uid: string; anonymous: boolean; verified: boolean } | null {
  const auth = useContext(AuthContext);
  const uid = auth?.status === 'ready' ? auth.user.uid : null;
  const anonymous = auth?.status === 'ready' ? auth.user.anonymous : false;
  const verified = auth?.status === 'ready' ? auth.user.emailVerified : false;
  return useMemo(() => (uid === null ? null : { uid, anonymous, verified }), [uid, anonymous, verified]);
}
