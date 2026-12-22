import { getFirebase } from '../firebase/app';

/**
 * How many documents a collection holds and the sum of their dates. Every change sets a new date, so two equal
 * fingerprints mean that nothing changed. Asking for it costs 1 read per 1,000 documents instead of 1 per document.
 */
export interface Fingerprint { count: number; sum: number }

export const NOTHING: Fingerprint = { count: 0, sum: 0 };

export function fingerprintOf(times: Record<string, number>): Fingerprint {
  const all = Object.values(times);
  return { count: all.length, sum: all.reduce((a, b) => a + b, 0) };
}

export function sameFingerprint(a: Fingerprint, b: Fingerprint): boolean {
  return a.count === b.count && a.sum === b.sum;
}

/** The fingerprint of the pulled documents the app dropped as malformed: the server keeps counting them. */
export function skippedIn(raw: { id: string; data: unknown }[], kept: Record<string, unknown>, field: string): Fingerprint {
  const times: Record<string, number> = {};
  for (const { id, data } of raw) {
    const at = (data as Record<string, unknown> | null)?.[field];
    if (!(id in kept) && typeof at === 'number') times[id] = at;
  }
  return fingerprintOf(times);
}

/** Asks Firestore for the fingerprint of users/{uid}/{name}; Firebase is only loaded when this runs. */
export async function readFingerprint(uid: string, name: string, field: string): Promise<Fingerprint> {
  const { collection, count, getAggregateFromServer, sum } = require('firebase/firestore') as typeof import('firebase/firestore');
  const snap = await getAggregateFromServer(collection(getFirebase().db, 'users', uid, name), { count: count(), sum: sum(field) });
  return snap.data();
}
