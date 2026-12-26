import { isOffensiveName } from './offensive';

export type UsernameProblem = 'length' | 'chars' | 'offensive';

const FORMAT = /^[a-z0-9_]+$/;
export const MIN_USERNAME = 3;
export const MAX_USERNAME = 20;

/** What the app sends and shows: trimmed and lowercased. */
export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Checks a normalized name; characters are checked first so "juan perez" reports 'chars', not 'length'. */
export function usernameProblem(name: string): UsernameProblem | null {
  if (name.length > 0 && !FORMAT.test(name)) return 'chars';
  if (name.length < MIN_USERNAME || name.length > MAX_USERNAME) return 'length';
  return null;
}

/** The same for a name somebody is about to take: it cannot be offensive either. */
export function newUsernameProblem(name: string): UsernameProblem | null {
  return usernameProblem(name) ?? (isOffensiveName(name) ? 'offensive' : null);
}

/** The name is already reserved by someone else. */
export class UsernameTakenError extends Error {
  constructor() {
    super('username-taken');
    this.name = 'UsernameTakenError';
  }
}

/** The name does not pass newUsernameProblem. */
export class UsernameFormatError extends Error {
  constructor(public problem: UsernameProblem) {
    super(`username-${problem}`);
    this.name = 'UsernameFormatError';
  }
}
