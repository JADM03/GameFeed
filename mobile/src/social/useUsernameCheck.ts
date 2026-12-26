import { useEffect, useState } from 'react';
import { newUsernameProblem, normalizeUsername, type UsernameProblem } from './username';

export const AVAILABILITY_DEBOUNCE_MS = 400;

export interface UsernameCheck {
  name: string;
  /** Format problem to show; nothing while the field is empty. Never triggers a read. */
  problem: UsernameProblem | null;
  /** True once the debounced availability read said the name is taken. */
  taken: boolean;
}

/** Validates the typed name at once and, when the format is fine, asks whether it is free after 400 ms without typing. */
export function useUsernameCheck(raw: string, isAvailable: (name: string) => Promise<boolean>, own?: string | null): UsernameCheck {
  const name = normalizeUsername(raw);
  const problem = name === '' ? null : newUsernameProblem(name);
  const [answer, setAnswer] = useState<{ name: string; free: boolean } | null>(null);
  const check = name !== '' && problem === null && name !== own;

  useEffect(() => {
    if (!check) return;
    let live = true;
    const timer = setTimeout(() => {
      isAvailable(name).then((free) => { if (live) setAnswer({ name, free }); }, () => {});
    }, AVAILABILITY_DEBOUNCE_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [check, name, isAvailable]);

  return { name, problem, taken: check && answer?.name === name && !answer.free };
}
