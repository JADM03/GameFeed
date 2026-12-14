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
 * Firestore answers permission-denied for a name that already exists. On that error, asks again whether the name is
 * free: if it is now taken the failure is a UsernameTakenError, otherwise the original error is rethrown.
 */
export async function guardTaken(write: () => Promise<void>, isAvailable: (name: string) => Promise<boolean>, name: string): Promise<void> {
  try {
    await write();
  } catch (e) {
    if (isPermissionDenied(e) && !(await isAvailable(name))) throw new UsernameTakenError();
    throw e;
  }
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
      }, remote.isAvailable, name);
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
      }, remote.isAvailable, to);
    },
  };
  return remote;
}
