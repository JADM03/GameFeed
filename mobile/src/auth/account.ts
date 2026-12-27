type AccountSession = { anonymous: boolean; verified: boolean };

/** A full account is a registered one whose email is verified; anything else behaves like an anonymous session. */
export const isFullAccount = (s: AccountSession | null): boolean => s !== null && !s.anonymous && s.verified;

/** What a session still needs before it can use the public features: nothing, an account, or a verified email. */
export function accountGate(s: AccountSession | null): 'ok' | 'signUp' | 'verify' {
  if (s === null || s.anonymous) return 'signUp';
  return s.verified ? 'ok' : 'verify';
}

/** Changes when the account, or what it may do, changes. '' without a session. */
export const sessionKeyOf = (s: (AccountSession & { uid: string }) | null): string =>
  (s ? `${s.anonymous ? 'a' : s.verified ? 'r' : 'u'}:${s.uid}` : '');
