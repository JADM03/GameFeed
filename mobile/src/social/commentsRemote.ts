import { getFirebase } from '../firebase/app';
import { COMMENTS_PAGE, commentLikeKey, type CommentItem, type CommentsPage } from './comments';

export interface CommentsRemote {
  count(appid: number): Promise<number>;
  comments(appid: number, cursor?: unknown): Promise<CommentsPage>;
  replies(appid: number, cid: string, cursor?: unknown): Promise<CommentsPage>;
  post(uid: string, username: string, appid: number, text: string, parent: string | null): Promise<CommentItem>;
  remove(uid: string, appid: number, id: string, parent: string | null): Promise<void>;
  like(uid: string, appid: number, id: string, parent: string | null, now: number): Promise<void>;
  unlike(uid: string, appid: number, id: string, parent: string | null): Promise<void>;
  /** Keys (commentLikeKey) of the given items that the account has liked. */
  likedAmong(uid: string, appid: number, items: { id: string; parent: string | null }[]): Promise<Set<string>>;
}

function millis(v: unknown): number | null {
  if (typeof v === 'object' && v !== null && typeof (v as { toMillis?: unknown }).toMillis === 'function') {
    const n = (v as { toMillis(): number }).toMillis();
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Builds items from pulled documents, dropping those without the contract fields. Replies get replies: 0. */
export function commentsFromDocs(docs: { id: string; data: unknown }[], parent: string | null): CommentItem[] {
  const out: CommentItem[] = [];
  for (const { id, data } of docs) {
    if (typeof data !== 'object' || data === null) continue;
    const d = data as Record<string, unknown>;
    const createdAt = millis(d.createdAt);
    if (
      typeof d.uid !== 'string' || typeof d.username !== 'string' || typeof d.text !== 'string' ||
      createdAt === null || typeof d.likes !== 'number' || typeof d.deleted !== 'boolean'
    ) continue;
    let replies = 0;
    if (parent === null) {
      if (typeof d.replies !== 'number') continue;
      replies = d.replies;
    }
    out.push({
      id, parent, uid: d.uid, username: d.username, text: d.text, createdAt, likes: d.likes, replies, deleted: d.deleted,
      ...(typeof d.reports === 'number' && d.reports > 0 && d.reviewed !== true ? { reports: d.reports } : {}),
    });
  }
  return out;
}

/** Firestore adapter; Firebase is only loaded when one of its methods runs. */
export function firestoreCommentsRemote(): CommentsRemote {
  const fs = () => require('firebase/firestore') as typeof import('firebase/firestore');
  const target = (appid: number, id: string, parent: string | null) => {
    const { doc } = fs();
    const { db } = getFirebase();
    return parent === null
      ? doc(db, 'games', String(appid), 'comments', id)
      : doc(db, 'games', String(appid), 'comments', parent, 'replies', id);
  };
  return {
    async count(appid) {
      const { doc, getDoc } = fs();
      const snap = await getDoc(doc(getFirebase().db, 'commentCounts', String(appid)));
      const c = snap.exists() ? (snap.data() as { count?: unknown }).count : 0;
      return typeof c === 'number' ? c : 0;
    },
    async comments(appid, cursor) {
      const { collection, getDocs, limit, orderBy, query, startAfter } = fs();
      const col = collection(getFirebase().db, 'games', String(appid), 'comments');
      const parts = [orderBy('likes', 'desc'), orderBy('createdAt', 'desc'), ...(cursor ? [startAfter(cursor as never)] : []), limit(COMMENTS_PAGE)];
      const snap = await getDocs(query(col, ...parts));
      const last = snap.docs.length === COMMENTS_PAGE ? snap.docs[snap.docs.length - 1] : null;
      return { items: commentsFromDocs(snap.docs.map((d) => ({ id: d.id, data: d.data() })), null), cursor: last };
    },
    async replies(appid, cid, cursor) {
      const { collection, getDocs, limit, orderBy, query, startAfter } = fs();
      const col = collection(getFirebase().db, 'games', String(appid), 'comments', cid, 'replies');
      const parts = [orderBy('createdAt', 'asc'), ...(cursor ? [startAfter(cursor as never)] : []), limit(COMMENTS_PAGE)];
      const snap = await getDocs(query(col, ...parts));
      const last = snap.docs.length === COMMENTS_PAGE ? snap.docs[snap.docs.length - 1] : null;
      return { items: commentsFromDocs(snap.docs.map((d) => ({ id: d.id, data: d.data() })), cid), cursor: last };
    },
    async post(uid, username, appid, text, parent) {
      const { doc, increment, runTransaction, serverTimestamp } = fs();
      const { db } = getFirebase();
      const clean = text.trim();
      const control = doc(db, 'users', uid, 'commentSeq', String(appid));
      const counts = doc(db, 'commentCounts', String(appid));
      const id = await runTransaction(db, async (tx) => {
        const snap = await tx.get(control);
        const prev = snap.exists() ? (snap.data() as { n?: unknown }).n : 0;
        const next = (typeof prev === 'number' ? prev : 0) + 1;
        const newId = `${uid}_${next}`;
        tx.set(control, {
          n: next, lastId: newId, lastParent: parent ?? '', lastOp: 'create',
          lastAt: serverTimestamp(), lastCreateAt: serverTimestamp(),
        });
        const base = { uid, username, text: clean, createdAt: serverTimestamp(), likes: 0, deleted: false };
        tx.set(target(appid, newId, parent), parent === null ? { ...base, replies: 0 } : base);
        tx.set(counts, { count: increment(1) }, { merge: true });
        if (parent !== null) tx.update(target(appid, parent, null), { replies: increment(1) });
        return newId;
      });
      return { id, parent, uid, username, text: clean, createdAt: Date.now(), likes: 0, replies: 0, deleted: false };
    },
    async remove(uid, appid, id, parent) {
      const { doc, increment, serverTimestamp, writeBatch } = fs();
      const { db } = getFirebase();
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'users', uid, 'commentSeq', String(appid)),
        { lastId: id, lastParent: parent ?? '', lastOp: 'delete', lastAt: serverTimestamp() },
        { merge: true },
      );
      batch.update(target(appid, id, parent), { deleted: true, text: '' });
      batch.set(doc(db, 'commentCounts', String(appid)), { count: increment(-1) }, { merge: true });
      if (parent !== null) batch.update(target(appid, parent, null), { replies: increment(-1) });
      await batch.commit();
    },
    async like(uid, appid, id, parent, now) {
      const { doc, increment, writeBatch } = fs();
      const { db } = getFirebase();
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', uid, 'commentLikes', commentLikeKey(appid, id, parent)), {
        appid: Math.trunc(appid), cid: parent ?? id, rid: parent === null ? '' : id, likedAt: Math.round(now),
      });
      batch.update(target(appid, id, parent), { likes: increment(1) });
      await batch.commit();
    },
    async unlike(uid, appid, id, parent) {
      const { doc, increment, writeBatch } = fs();
      const { db } = getFirebase();
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', uid, 'commentLikes', commentLikeKey(appid, id, parent)));
      batch.update(target(appid, id, parent), { likes: increment(-1) });
      await batch.commit();
    },
    async likedAmong(uid, appid, items) {
      const { collection, documentId, getDocs, query, where } = fs();
      const { db } = getFirebase();
      const keys = items.map((i) => commentLikeKey(appid, i.id, i.parent));
      const found = new Set<string>();
      for (let i = 0; i < keys.length; i += 30) {
        const snap = await getDocs(query(collection(db, 'users', uid, 'commentLikes'), where(documentId(), 'in', keys.slice(i, i + 30))));
        snap.docs.forEach((d) => found.add(d.id));
      }
      return found;
    },
  };
}
