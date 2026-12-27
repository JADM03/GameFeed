import type { KeyValueStore } from '../data/catalogClient';
import { emptyProfile, type Profile } from './profile';

const PROFILE_KEY = 'profile:v1';
/** Present once the genre question was answered or skipped. */
const GENRES_KEY = 'genres:v1';

const isNumberArray = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => typeof n === 'number');

function isProfile(x: unknown): x is Omit<Profile, 'hidden'> & { hidden?: number[] } {
  if (typeof x !== 'object' || x === null) return false;
  const o = x as Record<string, unknown>;
  return (
    o.version === 1 &&
    typeof o.weights === 'object' && o.weights !== null && !Array.isArray(o.weights) &&
    typeof o.signalCount === 'number' &&
    isNumberArray(o.seen) &&
    (o.hidden === undefined || isNumberArray(o.hidden))
  );
}

export async function loadProfile(store: KeyValueStore): Promise<Profile> {
  const raw = await store.getItem(PROFILE_KEY);
  if (raw === null) return emptyProfile();
  try {
    const parsed: unknown = JSON.parse(raw);
    return isProfile(parsed) ? { ...parsed, hidden: parsed.hidden ?? [] } : emptyProfile();
  } catch {
    return emptyProfile();
  }
}

export async function wasAskedGenres(store: KeyValueStore): Promise<boolean> {
  return (await store.getItem(GENRES_KEY)) !== null;
}

/** Forgets the tastes and that the genres were asked. */
export async function clearProfile(store: KeyValueStore): Promise<void> {
  await store.removeItem(PROFILE_KEY);
  await store.removeItem(GENRES_KEY);
}

export async function saveAskedGenres(store: KeyValueStore): Promise<void> {
  await store.setItem(GENRES_KEY, '1');
}

export async function saveProfile(store: KeyValueStore, p: Profile): Promise<void> {
  await store.setItem(PROFILE_KEY, JSON.stringify(p));
}
