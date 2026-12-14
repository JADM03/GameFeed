import { getFirebase } from '../firebase/app';
import { UsernameTakenError } from './username';

export interface IdentityRemote {
  isAvailable(name: string): Promise<boolean>;
  loadProfile(uid: string): Promise<{ username: string } | null>;
  /** Throws UsernameTakenError when the name already exists. */
  reserve(uid: string, name: string): Promise<void>;
  /** Throws UsernameTakenError when the new name already exists. */
  rename(uid: string, from: string, to: string): Promise<void>;
}

const isPermissionDenied = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && (e as { code: unknown }).code === 'permission-denied';

/**
 * Firestore answers permission-denied for a name that already exists. On that error, reads who owns the name: if it
 * is the caller, an earlier attempt committed although the client saw an error, so the write counts as done; if it
 * is someone else the failure is a UsernameTakenError; if it is free the original error is rethrown.
 */
export async function guardTaken(
  write: () => Promise<void>,
  ownerOf: (name: string) => Promise<string | null>,
  name: string,
  uid: string,
): Promise<void> {
  try {
    await write();
  } catch (e) {
    if (!isPermissionDenied(e)) throw e;
    const owner = await ownerOf(name);
    if (owner === uid) return;
    if (owner !== null) throw new UsernameTakenError();
    throw e;
  }
}

/** The uid that holds a username, or null when it is free (or the document has no uid). */
async function ownerOf(name: string): Promise<string | null> {
  const { doc, getDoc } = require('firebase/firestore') as typeof import('firebase/firestore');
  const snap = await getDoc(doc(getFirebase().db, 'usernames', name));
  if (!snap.exists()) return null;
  const uid = (snap.data() as { uid?: unknown }).uid;
  return typeof uid === 'string' ? uid : '';
}

/** Firestore adapter; Firebase is only loaded when one of its methods runs. */
export function firestoreIdentityRemote(): IdentityRemote {
  const fs = () => require('firebase/firestore') as typeof import('firebase/firestore');
  const remote: IdentityRemote = {
    async isAvailable(name) {
      const { doc, getDoc } = fs();
      return !(await getDoc(doc(getFirebase().db, 'usernames', name))).exists();
    },
    async loadProfile(uid) {
      const { doc, getDoc } = fs();
      const snap = await getDoc(doc(getFirebase().db, 'profiles', uid));
      const username = snap.exists() ? (snap.data() as { username?: unknown }).username : undefined;
      return typeof username === 'string' ? { username } : null;
    },
    reserve(uid, name) {
      return guardTaken(async () => {
        const { doc, writeBatch } = fs();
        const { db } = getFirebase();
        const batch = writeBatch(db);
        batch.set(doc(db, 'usernames', name), { uid });
        batch.set(doc(db, 'profiles', uid), { username: name, createdAt: Date.now() });
        await batch.commit();
      }, ownerOf, name, uid);
    },
    rename(uid, from, to) {
      return guardTaken(async () => {
        const { doc, getDoc, writeBatch } = fs();
        const { db } = getFirebase();
        const current = await getDoc(doc(db, 'profiles', uid));
        const created = current.exists() ? (current.data() as { createdAt?: unknown }).createdAt : undefined;
        const batch = writeBatch(db);
        batch.set(doc(db, 'usernames', to), { uid });
        batch.delete(doc(db, 'usernames', from));
        batch.set(doc(db, 'profiles', uid), { username: to, createdAt: typeof created === 'number' ? created : Date.now() });
        await batch.commit();
      }, ownerOf, to, uid);
    },
  };
  return remote;
}
