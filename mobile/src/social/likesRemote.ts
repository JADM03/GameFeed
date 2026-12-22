import { getFirebase } from '../firebase/app';
import { readFingerprint, type Fingerprint } from '../sync/fingerprint';

export interface LikesRemote {
  /** How many likes the account has and the sum of their dates. */
  check(uid: string): Promise<Fingerprint>;
  /** appid -> likedAt for every like of the account. */
  pull(uid: string): Promise<Record<string, number>>;
  /** One batch: users/{uid}/likes/{appid} and likeCounts/{appid} +1. */
  like(uid: string, appid: number, now: number): Promise<void>;
  /** One batch: delete users/{uid}/likes/{appid} and likeCounts/{appid} -1. */
  unlike(uid: string, appid: number): Promise<void>;
}

/** Builds appid -> likedAt from pulled documents, dropping malformed ones and those whose id is not their appid. */
export function likesFromDocs(docs: { id: string; data: unknown }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { id, data } of docs) {
    if (typeof data !== 'object' || data === null) continue;
    const d = data as Record<string, unknown>;
    if (typeof d.appid === 'number' && String(d.appid) === id && typeof d.likedAt === 'number') out[id] = d.likedAt;
  }
  return out;
}

/** Firestore adapter; Firebase is only loaded when one of its methods runs. */
export function firestoreLikesRemote(): LikesRemote {
  const fs = () => require('firebase/firestore') as typeof import('firebase/firestore');
  return {
    check: (uid) => readFingerprint(uid, 'likes', 'likedAt'),
    async pull(uid) {
      const { collection, getDocs } = fs();
      const snap = await getDocs(collection(getFirebase().db, 'users', uid, 'likes'));
      return likesFromDocs(snap.docs.map((d) => ({ id: d.id, data: d.data() })));
    },
    async like(uid, appid, now) {
      const { doc, increment, writeBatch } = fs();
      const { db } = getFirebase();
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', uid, 'likes', String(appid)), { appid, likedAt: now });
      batch.set(doc(db, 'likeCounts', String(appid)), { count: increment(1) }, { merge: true });
      await batch.commit();
    },
    async unlike(uid, appid) {
      const { doc, increment, writeBatch } = fs();
      const { db } = getFirebase();
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', uid, 'likes', String(appid)));
      batch.set(doc(db, 'likeCounts', String(appid)), { count: increment(-1) }, { merge: true });
      await batch.commit();
    },
  };
}
