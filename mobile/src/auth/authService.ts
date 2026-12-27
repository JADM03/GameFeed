import { getFirebase } from '../firebase/app';

export interface AuthUser { uid: string; email: string | null; anonymous: boolean; emailVerified: boolean }
export type AuthErrorCode =
  | 'email-in-use' | 'invalid-email' | 'weak-password' | 'wrong-credentials'
  | 'network' | 'too-many-requests' | 'unknown';

export class AuthError extends Error {
  constructor(public code: AuthErrorCode) {
    super(code);
    this.name = 'AuthError';
  }
}

export interface AuthService {
  onChange(cb: (user: AuthUser | null) => void): () => void;
  signInAnonymously(): Promise<void>;
  linkEmail(email: string, password: string): Promise<void>;
  signInEmail(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** Forces a new ID token so security rules see the current sign-in provider (after linking an email). */
  refreshToken(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  /** Sends the verification email to the current user. */
  sendVerification(): Promise<void>;
  /** Reloads the current user, forces a new token and emits the updated user through onChange. */
  reloadUser(): Promise<void>;
  /** Checks the password of the current account; rejects with wrong-credentials. */
  reauthenticate(password: string): Promise<void>;
  /** Deletes the sign-in itself. Asks for the password again, because Firebase wants a recent sign-in. */
  deleteUser(password: string): Promise<void>;
}

function mapFirebaseError(e: unknown): AuthError {
  if (e instanceof AuthError) return e;
  const code = typeof e === 'object' && e !== null && 'code' in e ? String((e as { code: unknown }).code) : '';
  switch (code) {
    case 'auth/email-already-in-use':
    case 'auth/credential-already-in-use':
      return new AuthError('email-in-use');
    case 'auth/invalid-email':
      return new AuthError('invalid-email');
    case 'auth/weak-password':
      return new AuthError('weak-password');
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
      return new AuthError('wrong-credentials');
    case 'auth/network-request-failed':
      return new AuthError('network');
    case 'auth/too-many-requests':
      return new AuthError('too-many-requests');
    default:
      return new AuthError('unknown');
  }
}

async function wrap<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    throw mapFirebaseError(e);
  }
}

const toUser = (u: { uid: string; email: string | null; isAnonymous: boolean; emailVerified: boolean }): AuthUser =>
  ({ uid: u.uid, email: u.email, anonymous: u.isAnonymous, emailVerified: u.emailVerified });

/** Real adapter. Firebase is only loaded when a method runs. */
export function firebaseAuthService(): AuthService {
  const fb = () => require('firebase/auth') as typeof import('firebase/auth');
  const extra = new Set<(user: AuthUser | null) => void>();
  const reauthenticated = async (password: string) => {
    const user = getFirebase().auth.currentUser;
    if (!user?.email) throw new AuthError('unknown');
    await fb().reauthenticateWithCredential(user, fb().EmailAuthProvider.credential(user.email, password));
    return user;
  };
  return {
    onChange(cb) {
      extra.add(cb);
      const off = fb().onAuthStateChanged(getFirebase().auth, (u) => cb(u ? toUser(u) : null));
      return () => { extra.delete(cb); off(); };
    },
    signInAnonymously: () => wrap(async () => { await fb().signInAnonymously(getFirebase().auth); }),
    linkEmail: (email, password) => wrap(async () => {
      const user = getFirebase().auth.currentUser;
      if (!user) throw new AuthError('unknown');
      const result = await fb().linkWithCredential(user, fb().EmailAuthProvider.credential(email, password));
      // Linking keeps the uid and does not trigger onAuthStateChanged, so listeners are told here.
      extra.forEach((cb) => cb(toUser(result.user)));
      // The account is already created: a failed send must not fail the registration (it can be sent again later).
      try { await fb().sendEmailVerification(result.user); } catch { /* resent from settings */ }
    }),
    signInEmail: (email, password) => wrap(async () => { await fb().signInWithEmailAndPassword(getFirebase().auth, email, password); }),
    signOut: () => wrap(() => fb().signOut(getFirebase().auth)),
    refreshToken: () => wrap(async () => { await getFirebase().auth.currentUser?.getIdToken(true); }),
    sendPasswordReset: (email) => wrap(() => fb().sendPasswordResetEmail(getFirebase().auth, email)),
    sendVerification: () => wrap(async () => {
      const user = getFirebase().auth.currentUser;
      if (!user) throw new AuthError('unknown');
      await fb().sendEmailVerification(user);
    }),
    reloadUser: () => wrap(async () => {
      const user = getFirebase().auth.currentUser;
      if (!user) return;
      await user.reload();
      await user.getIdToken(true);
      extra.forEach((cb) => cb(toUser(user)));
    }),
    reauthenticate: (password) => wrap(async () => { await reauthenticated(password); }),
    deleteUser: (password) => wrap(async () => { await fb().deleteUser(await reauthenticated(password)); }),
  };
}
