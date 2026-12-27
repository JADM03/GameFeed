import type { DocumentReference, Query, QueryDocumentSnapshot } from 'firebase/firestore';
import { getFirebase } from '../firebase/app';
import { firestore } from '../firebase/firestore';
import { firestoreCommentsRemote } from '../social/commentsRemote';
import { firestoreLikesRemote } from '../social/likesRemote';
import { withTimeout } from '../sync/lww';

export interface AccountEraser {
  /**
   * Erases everything the account keeps in Firestore; the sign-in itself is not its business. Safe to repeat: a second
   * run finishes what the first one left. Rejects before erasing anything when it cannot list what there is.
   */
  erase(uid: string, onProgress?: (done: number, total: number) => void): Promise<void>;
}

/** Longest wait for each read or write: without a connection Firestore would wait for ever. */
const STEP_TIMEOUT_MS = 20_000;
const PAGE = 50;
/** Below the 500 writes a batch admits. */
const BATCH = 300;
/** Games, likes or chats worked on at the same time. */
const PARALLEL = 5;

/** The collections under users/{uid} that nothing else depends on. */
const PRIVATE = ['cart', 'saved', 'folders', 'blocks'];

const step = <T>(p: Promise<T>): Promise<T> => withTimeout(p, STEP_TIMEOUT_MS);

async function inParallel<T>(items: T[], run: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item);
  }));
}

interface Post { ref: DocumentReference; appid: string; id: string; parent: string | null; deleted: boolean }

/** The author's own replies in every game (Firestore needs the index on replies.uid for this). */
async function ownReplies(uid: string): Promise<Post[]> {
  const { collectionGroup, getDocs, limit, query, startAfter, where } = firestore();
  const mine = query(collectionGroup(getFirebase().db, 'replies'), where('uid', '==', uid), limit(PAGE));
  const found: QueryDocumentSnapshot[] = [];
  for (let page: Query = mine; ;) {
    const { docs } = await step(getDocs(page));
    found.push(...docs);
    if (docs.length < PAGE) break;
    page = query(mine, startAfter(docs[docs.length - 1]));
  }
  return found.filter((d) => d.get('username') !== '').map((d) => {
    // games/{appid}/comments/{cid}/replies/{rid}
    const [, appid, , parent] = d.ref.path.split('/');
    return { ref: d.ref, appid, id: d.id, parent, deleted: d.get('deleted') === true };
  });
}

/** The author's own comments: their ids are {uid}_{n}, up to the last number used in each game. */
async function ownComments(uid: string, games: QueryDocumentSnapshot[]): Promise<Post[]> {
  const { doc, getDoc } = firestore();
  const { db } = getFirebase();
  const found: Post[] = [];
  const ids = games.flatMap((g) => Array.from({ length: Number(g.get('n')) || 0 }, (_, i) => ({ appid: g.id, id: `${uid}_${i + 1}` })));
  await inParallel(ids, async ({ appid, id }) => {
    const ref = doc(db, 'games', appid, 'comments', id);
    const snap = await step(getDoc(ref));
    // A number without a comment was a reply.
    if (snap.exists() && snap.get('username') !== '') found.push({ ref, appid, id, parent: null, deleted: snap.get('deleted') === true });
  });
  return found;
}

/** Empties a comment or reply and takes the name off it, moving the counters as a normal deletion does. */
async function erasePost(uid: string, post: Post): Promise<void> {
  const { doc, increment, serverTimestamp, updateDoc, writeBatch } = firestore();
  const { db } = getFirebase();
  if (post.deleted) return updateDoc(post.ref, { username: '' });
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', uid, 'commentSeq', post.appid), {
    lastId: post.id, lastParent: post.parent ?? '', lastOp: 'delete', lastAt: serverTimestamp(),
  });
  batch.update(post.ref, { deleted: true, text: '', username: '' });
  batch.update(doc(db, 'commentCounts', post.appid), { count: increment(-1) });
  if (post.parent !== null) batch.update(doc(db, 'games', post.appid, 'comments', post.parent), { replies: increment(-1) });
  return batch.commit();
}

async function deleteAll(refs: DocumentReference[]): Promise<void> {
  const { writeBatch } = firestore();
  for (let i = 0; i < refs.length; i += BATCH) {
    const batch = writeBatch(getFirebase().db);
    for (const ref of refs.slice(i, i + BATCH)) batch.delete(ref);
    await step(batch.commit());
  }
}

/** The account's messages in a chat, and the preview when it shows one of them. The other person's stay. */
async function eraseMessages(uid: string, chat: QueryDocumentSnapshot): Promise<void> {
  const { collection, getDocs, query, updateDoc, where } = firestore();
  const mine = await step(getDocs(query(collection(chat.ref, 'messages'), where('from', '==', uid))));
  await deleteAll(mine.docs.map((d) => d.ref));
  if (chat.get('lastFrom') === uid && chat.get('lastText') !== '') await step(updateDoc(chat.ref, { lastText: '' }));
}

/** Firestore adapter; Firebase is only loaded when it runs. */
export function firestoreAccountEraser(): AccountEraser {
  return {
    async erase(uid, onProgress) {
      const { collection, doc, getDoc, getDocs, orderBy, query, where, writeBatch } = firestore();
      const { db } = getFirebase();
      const own = async (name: string) => (await step(getDocs(collection(db, 'users', uid, name)))).docs;

      // Everything is listed before anything is erased, so a missing index or a lost connection changes nothing.
      const [profile, replies, games, likes, commentLikes, chats, ...rest] = await Promise.all([
        step(getDoc(doc(db, 'profiles', uid))),
        ownReplies(uid),
        own('commentSeq'),
        own('likes'),
        own('commentLikes'),
        step(getDocs(query(collection(db, 'chats'), where('members', 'array-contains', uid), orderBy('lastAt', 'desc')))),
        ...PRIVATE.map(own),
      ]);
      const posts = [...await ownComments(uid, games), ...replies];

      const total = posts.length + likes.length + commentLikes.length + chats.size + 1;
      let done = 0;
      const tick = () => { done += 1; onProgress?.(done, total); };
      onProgress?.(done, total);

      // The name and the profile first: the rules only open the rest of the deletion without them.
      if (profile.exists()) {
        const batch = writeBatch(db);
        batch.delete(profile.ref);
        batch.delete(doc(db, 'usernames', String(profile.get('username'))));
        await step(batch.commit());
      }
      // One at a time within a game, because they share its control document.
      await inParallel(games, async (game) => {
        for (const post of posts.filter((p) => p.appid === game.id)) { await step(erasePost(uid, post)); tick(); }
      });
      await inParallel(likes, async (d) => { await step(firestoreLikesRemote().unlike(uid, Number(d.id))); tick(); });
      await inParallel(commentLikes, async (d) => {
        const { appid, cid, rid } = d.data() as { appid: number; cid: string; rid: string };
        const [id, parent] = rid === '' ? [cid, null] : [rid, cid];
        await step(firestoreCommentsRemote().unlike(uid, appid, id, parent));
        tick();
      });
      await inParallel(chats.docs, async (chat) => { await eraseMessages(uid, chat); tick(); });
      await deleteAll([...games, ...rest.flat()].map((d) => d.ref));
      await deleteAll([doc(db, 'users', uid)]);
      tick();
    },
  };
}
