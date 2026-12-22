import { getFirebase } from '../firebase/app';
import type { Folder, SavedGame, SavedState } from './saved';
import { isFolder, isSavedGame } from './savedStore';
import { readFingerprint, skippedIn, type Fingerprint } from '../sync/fingerprint';
import type { Pulled } from '../sync/lww';

export interface SavedRemote {
  checkGames(uid: string): Promise<Fingerprint>;
  checkFolders(uid: string): Promise<Fingerprint>;
  pullGames(uid: string): Promise<Pulled<SavedGame>>;
  pullFolders(uid: string): Promise<Pulled<Folder>>;
  /** One batch: games at users/{uid}/saved/{appid}, folders at users/{uid}/folders/{id}. */
  push(uid: string, p: { games: SavedGame[]; folders: Folder[] }): Promise<void>;
}

type RawDoc = { id: string; data: unknown };

/** Exactly the SavedGame fields, nothing else. */
function gameDoc(g: SavedGame): SavedGame {
  return {
    appid: g.appid, name: g.name, headerImage: g.headerImage, savedAt: g.savedAt,
    folders: [...g.folders], updatedAt: g.updatedAt, deleted: g.deleted,
  };
}

/** Exactly the Folder fields, nothing else. */
function folderDoc(f: Folder): Folder {
  return {
    id: f.id, name: f.name, system: f.system, createdAt: f.createdAt, updatedAt: f.updatedAt, deleted: f.deleted,
  };
}

/** Builds the state from pulled documents, dropping any that are malformed or whose id does not match. */
export function savedFromDocs(gameDocs: RawDoc[], folderDocs: RawDoc[]): SavedState {
  const state: SavedState = { games: {}, folders: {} };
  for (const { id, data } of gameDocs) {
    if (isSavedGame(data) && String(data.appid) === id) state.games[id] = gameDoc(data);
  }
  for (const { id, data } of folderDocs) {
    if (isFolder(data) && data.id === id) state.folders[id] = folderDoc(data);
  }
  return state;
}

/** Firestore adapter; Firebase is only loaded when one of its methods runs. */
export function firestoreSavedRemote(): SavedRemote {
  const fs = () => require('firebase/firestore') as typeof import('firebase/firestore');
  const read = async (uid: string, name: 'saved' | 'folders'): Promise<RawDoc[]> => {
    const { collection, getDocs } = fs();
    const snap = await getDocs(collection(getFirebase().db, 'users', uid, name));
    return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  };
  return {
    checkGames: (uid) => readFingerprint(uid, 'saved', 'updatedAt'),
    checkFolders: (uid) => readFingerprint(uid, 'folders', 'updatedAt'),
    async pullGames(uid) {
      const raw = await read(uid, 'saved');
      const docs = savedFromDocs(raw, []).games;
      return { docs, skipped: skippedIn(raw, docs, 'updatedAt') };
    },
    async pullFolders(uid) {
      const raw = await read(uid, 'folders');
      const docs = savedFromDocs([], raw).folders;
      return { docs, skipped: skippedIn(raw, docs, 'updatedAt') };
    },
    async push(uid, { games, folders }) {
      const { doc, writeBatch } = fs();
      const { db } = getFirebase();
      const batch = writeBatch(db);
      for (const g of games) batch.set(doc(db, 'users', uid, 'saved', String(g.appid)), gameDoc(g));
      for (const f of folders) batch.set(doc(db, 'users', uid, 'folders', f.id), folderDoc(f));
      await batch.commit();
    },
  };
}
