import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const A = 'userA';
const B = 'userB';
const ANON = 'anonUser';
const APPID = '730';
const NAMES: Record<string, string> = { [A]: 'ana', [B]: 'beto', [ANON]: 'anon_x' };

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    // Own project so it can run in parallel with rules.test.ts without sharing data.
    projectId: 'demo-gamefeed-comments',
    firestore: {
      rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  const docs: Record<string, Record<string, unknown>> = {};
  for (const [uid, name] of Object.entries(NAMES)) {
    docs[`usernames/${name}`] = { uid };
    docs[`profiles/${uid}`] = { username: name, createdAt: 1000 };
  }
  await seed(docs);
});

function registered(uid: string): Firestore {
  return env
    .authenticatedContext(uid, { email_verified: true, firebase: { sign_in_provider: 'password' } })
    .firestore();
}

function unverified(uid: string): Firestore {
  return env
    .authenticatedContext(uid, { email_verified: false, firebase: { sign_in_provider: 'password' } })
    .firestore();
}

function anonymous(): Firestore {
  return env.authenticatedContext(ANON, { firebase: { sign_in_provider: 'anonymous' } }).firestore();
}

function unauthenticated(): Firestore {
  return env.unauthenticatedContext().firestore();
}

/** Writes documents bypassing the rules. */
async function seed(docs: Record<string, Record<string, unknown>>): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [path, data] of Object.entries(docs)) {
      await setDoc(doc(db, path), data);
    }
  });
}

const past = (ms: number) => Timestamp.fromMillis(Date.now() - ms);

function seqDoc(n: number, lastId: string, lastParent = '', agoMs = 60_000, lastOp = 'create') {
  return { n, lastId, lastParent, lastOp, lastAt: past(agoMs), lastCreateAt: past(agoMs) };
}

function commentDoc(uid: string, extra: Record<string, unknown> = {}) {
  return {
    uid,
    username: NAMES[uid],
    text: 'hola',
    createdAt: past(60_000),
    likes: 0,
    replies: 0,
    deleted: false,
    ...extra,
  };
}

function replyDoc(uid: string, extra: Record<string, unknown> = {}) {
  const { replies: _ignored, ...rest } = commentDoc(uid, extra);
  return rest;
}

const commentPath = (cid: string) => `games/${APPID}/comments/${cid}`;
const replyPath = (cid: string, rid: string) => `games/${APPID}/comments/${cid}/replies/${rid}`;

function seqRef(db: Firestore, uid: string): DocumentReference {
  return doc(db, 'users', uid, 'commentSeq', APPID);
}

function postRef(db: Firestore, id: string, parent: string): DocumentReference {
  return parent ? doc(db, replyPath(parent, id)) : doc(db, commentPath(id));
}

type PublishOpts = {
  n?: number;
  id?: string;
  parent?: string;
  /** Full control document to write; null leaves it out of the batch. */
  seq?: Record<string, unknown> | null;
  data?: Record<string, unknown>;
  /** Fields left out of the post. */
  omit?: string[];
  /** commentCounts value; null leaves it out of the batch. */
  count?: unknown;
  /** Parent `replies` value (replies only); null leaves it out of the batch. */
  parentReplies?: unknown;
};

function publish(db: Firestore, uid: string, opts: PublishOpts = {}) {
  const parent = opts.parent ?? '';
  const n = opts.n ?? 1;
  const id = opts.id ?? `${uid}_${n}`;
  const batch = writeBatch(db);
  if (opts.seq !== null) {
    batch.set(
      seqRef(db, uid),
      opts.seq ?? {
        n,
        lastId: id,
        lastParent: parent,
        lastOp: 'create',
        lastAt: serverTimestamp(),
        lastCreateAt: serverTimestamp(),
      },
    );
  }
  const data: Record<string, unknown> = {
    uid,
    username: NAMES[uid],
    text: 'hola',
    createdAt: serverTimestamp(),
    likes: 0,
    deleted: false,
    ...(parent ? {} : { replies: 0 }),
    ...opts.data,
  };
  for (const key of opts.omit ?? []) delete data[key];
  batch.set(postRef(db, id, parent), data);
  if (opts.count !== null) {
    batch.set(doc(db, 'commentCounts', APPID), { count: opts.count ?? increment(1) }, { merge: true });
  }
  if (parent && opts.parentReplies !== null) {
    batch.update(doc(db, commentPath(parent)), { replies: opts.parentReplies ?? increment(1) });
  }
  return batch.commit();
}

type RemoveOpts = {
  seq?: Record<string, unknown> | null;
  data?: Record<string, unknown>;
  count?: unknown;
  parentReplies?: unknown;
};

function remove(db: Firestore, uid: string, id: string, parent = '', opts: RemoveOpts = {}) {
  const batch = writeBatch(db);
  if (opts.seq !== null) {
    batch.update(
      seqRef(db, uid),
      opts.seq ?? { lastId: id, lastParent: parent, lastOp: 'delete', lastAt: serverTimestamp() },
    );
  }
  batch.update(postRef(db, id, parent), opts.data ?? { deleted: true, text: '' });
  if (opts.count !== null) {
    batch.set(doc(db, 'commentCounts', APPID), { count: opts.count ?? increment(-1) }, { merge: true });
  }
  if (parent && opts.parentReplies !== null) {
    batch.update(doc(db, commentPath(parent)), { replies: opts.parentReplies ?? increment(-1) });
  }
  return batch.commit();
}

const likeKey = (cid: string, rid = '') => (rid ? `${APPID}_${cid}_${rid}` : `${APPID}_${cid}`);

type LikeOpts = {
  key?: string;
  /** Like document; null leaves it out of the batch. */
  likeDoc?: Record<string, unknown> | null;
  /** `likes` value; null leaves it out of the batch. */
  likes?: unknown;
};

function like(db: Firestore, uid: string, cid: string, rid = '', opts: LikeOpts = {}) {
  const batch = writeBatch(db);
  if (opts.likeDoc !== null) {
    batch.set(
      doc(db, 'users', uid, 'commentLikes', opts.key ?? likeKey(cid, rid)),
      opts.likeDoc ?? { appid: Number(APPID), cid, rid, likedAt: 2000 },
    );
  }
  if (opts.likes !== null) {
    batch.update(postRef(db, rid || cid, rid ? cid : ''), { likes: opts.likes ?? increment(1) });
  }
  return batch.commit();
}

function unlike(db: Firestore, uid: string, cid: string, rid = '', opts: { likes?: unknown; deleteLike?: boolean } = {}) {
  const batch = writeBatch(db);
  if (opts.deleteLike !== false) {
    batch.delete(doc(db, 'users', uid, 'commentLikes', likeKey(cid, rid)));
  }
  if (opts.likes !== null) {
    batch.update(postRef(db, rid || cid, rid ? cid : ''), { likes: opts.likes ?? increment(-1) });
  }
  return batch.commit();
}

/** A has one comment A_1 (seq n=1, long ago) and the counter at 1. */
async function seedOneComment(extra: Record<string, unknown> = {}) {
  await seed({
    [`users/${A}/commentSeq/${APPID}`]: seqDoc(1, `${A}_1`),
    [commentPath(`${A}_1`)]: commentDoc(A, extra),
    [`commentCounts/${APPID}`]: { count: 1 },
  });
}

/** A_1 by A with one reply B_1 by B; counter at 2. */
async function seedCommentWithReply() {
  await seed({
    [`users/${A}/commentSeq/${APPID}`]: seqDoc(1, `${A}_1`),
    [`users/${B}/commentSeq/${APPID}`]: seqDoc(1, `${B}_1`, `${A}_1`),
    [commentPath(`${A}_1`)]: commentDoc(A, { replies: 1 }),
    [replyPath(`${A}_1`, `${B}_1`)]: replyDoc(B),
    [`commentCounts/${APPID}`]: { count: 2 },
  });
}

describe('publishing comments', () => {
  it('first comment: control created with n 1, id A_1, counter created at 1', async () => {
    await assertSucceeds(publish(registered(A), A));
  });

  it('second comment after 10 s: n 2, id A_2', async () => {
    await seedOneComment();
    await assertSucceeds(publish(registered(A), A, { n: 2 }));
  });

  it('rejects a second comment within 10 s of the previous one', async () => {
    await seed({
      [`users/${A}/commentSeq/${APPID}`]: seqDoc(1, `${A}_1`, '', 5_000),
      [commentPath(`${A}_1`)]: commentDoc(A),
      [`commentCounts/${APPID}`]: { count: 1 },
    });
    await assertFails(publish(registered(A), A, { n: 2 }));
  });

  it('rejects an id that is not {uid}_{n+1}', async () => {
    await seedOneComment();
    const db = registered(A);
    await assertFails(publish(db, A, { n: 3 }));
    await assertFails(publish(db, A, { n: 2, id: `${A}_7` }));
    await assertFails(publish(db, A, { n: 2, id: `${B}_2` }));
    await assertFails(publish(registered(A), A, { n: 1 }));
  });

  it('rejects a comment without updating the control document', async () => {
    await seedOneComment();
    await assertFails(publish(registered(A), A, { n: 2, seq: null }));
  });

  it('rejects a control document that skips the server time or the create op', async () => {
    await seedOneComment();
    const db = registered(A);
    const base = { n: 2, lastId: `${A}_2`, lastParent: '', lastOp: 'create', lastAt: serverTimestamp(), lastCreateAt: serverTimestamp() };
    await assertFails(publish(db, A, { n: 2, seq: { ...base, lastCreateAt: past(30_000) } }));
    await assertFails(publish(db, A, { n: 2, seq: { ...base, lastAt: Timestamp.now() } }));
    await assertFails(publish(db, A, { n: 2, seq: { ...base, lastOp: 'delete' } }));
    await assertFails(publish(db, A, { n: 2, seq: { ...base, extra: 1 } }));
  });

  it('rejects a comment without raising commentCounts, or raising it by 2', async () => {
    const db = registered(A);
    await assertFails(publish(db, A, { count: null }));
    await assertFails(publish(db, A, { count: increment(2) }));
    await seedOneComment();
    await assertFails(publish(db, A, { n: 2, count: null }));
    await assertFails(publish(db, A, { n: 2, count: increment(2) }));
    await assertFails(publish(db, A, { n: 2, count: 5 }));
  });

  it('rejects a username that is not the profile one', async () => {
    await assertFails(publish(registered(A), A, { data: { username: 'beto' } }));
  });

  it('rejects an anonymous account', async () => {
    await assertFails(publish(anonymous(), ANON));
  });

  it('unverified account cannot post a comment', async () => {
    await assertFails(publish(unverified(A), A));
  });

  it('rejects writing as another uid', async () => {
    await assertFails(publish(registered(A), A, { data: { uid: B } }));
  });

  it('text: empty, only spaces and 501 are rejected; 500 is accepted', async () => {
    const db = registered(A);
    await assertFails(publish(db, A, { data: { text: '' } }));
    await assertFails(publish(db, A, { data: { text: '   \n ' } }));
    await assertFails(publish(db, A, { data: { text: 'a'.repeat(501) } }));
    await assertFails(publish(db, A, { data: { text: 5 } }));
    await assertSucceeds(publish(db, A, { data: { text: 'a'.repeat(500) } }));
  });

  it('rejects non-zero likes or replies, deleted true, extra or missing fields', async () => {
    const db = registered(A);
    await assertFails(publish(db, A, { data: { likes: 3 } }));
    await assertFails(publish(db, A, { data: { replies: 1 } }));
    await assertFails(publish(db, A, { data: { deleted: true } }));
    await assertFails(publish(db, A, { data: { pinned: true } }));
    await assertFails(publish(db, A, { omit: ['replies'] }));
    await assertFails(publish(db, A, { omit: ['deleted'] }));
  });

  it('rejects a createdAt that is not the server time', async () => {
    await assertFails(publish(registered(A), A, { data: { createdAt: Timestamp.now() } }));
  });

  it('rejects a comment in a non-numeric game id', async () => {
    const db = registered(A);
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', A, 'commentSeq', 'abc'), {
      n: 1, lastId: `${A}_1`, lastParent: '', lastOp: 'create', lastAt: serverTimestamp(), lastCreateAt: serverTimestamp(),
    });
    batch.set(doc(db, 'games/abc/comments', `${A}_1`), {
      uid: A, username: 'ana', text: 'x', createdAt: serverTimestamp(), likes: 0, replies: 0, deleted: false,
    });
    batch.set(doc(db, 'commentCounts', 'abc'), { count: increment(1) }, { merge: true });
    await assertFails(batch.commit());
  });
});

describe('counters need their justifying document', () => {
  it('rejects raising commentCounts alone or with a control that names no new comment', async () => {
    await seedOneComment();
    const db = registered(A);
    await assertFails(setDoc(doc(db, 'commentCounts', APPID), { count: increment(1) }, { merge: true }));
    const batch = writeBatch(db);
    batch.set(seqRef(db, A), {
      n: 2, lastId: `${A}_2`, lastParent: '', lastOp: 'create', lastAt: serverTimestamp(), lastCreateAt: serverTimestamp(),
    });
    batch.set(doc(db, 'commentCounts', APPID), { count: increment(1) }, { merge: true });
    await assertFails(batch.commit());
  });

  it('rejects creating commentCounts from nothing', async () => {
    await assertFails(setDoc(doc(registered(A), 'commentCounts', APPID), { count: 1 }));
  });

  it('rejects raising a parent replies without creating the reply', async () => {
    await seedOneComment();
    const db = registered(B);
    await assertFails(
      setDoc(doc(db, commentPath(`${A}_1`)), { replies: increment(1) }, { merge: true }),
    );
    const batch = writeBatch(db);
    batch.set(seqRef(db, B), {
      n: 1, lastId: `${B}_1`, lastParent: `${A}_1`, lastOp: 'create', lastAt: serverTimestamp(), lastCreateAt: serverTimestamp(),
    });
    batch.update(doc(db, commentPath(`${A}_1`)), { replies: increment(1) });
    batch.set(doc(db, 'commentCounts', APPID), { count: increment(1) }, { merge: true });
    await assertFails(batch.commit());
  });

  it('rejects a reply that does not raise the parent replies (or raises it by 2)', async () => {
    await seedOneComment();
    const db = registered(B);
    await assertFails(publish(db, B, { parent: `${A}_1`, parentReplies: null }));
    await assertFails(publish(db, B, { parent: `${A}_1`, parentReplies: increment(2) }));
  });

  it('rejects lowering commentCounts without deleting anything', async () => {
    await seedOneComment();
    const db = registered(A);
    await assertFails(setDoc(doc(db, 'commentCounts', APPID), { count: increment(-1) }, { merge: true }));
    const batch = writeBatch(db);
    batch.update(seqRef(db, A), { lastId: `${A}_1`, lastParent: '', lastOp: 'delete', lastAt: serverTimestamp() });
    batch.set(doc(db, 'commentCounts', APPID), { count: increment(-1) }, { merge: true });
    await assertFails(batch.commit());
  });

  it('commentCounts cannot be deleted', async () => {
    await seedOneComment();
    await assertFails(deleteDoc(doc(registered(A), 'commentCounts', APPID)));
  });
});

describe('replies', () => {
  it('B replies to an existing comment: control, reply, counter and parent replies in one batch', async () => {
    await seedOneComment();
    await assertSucceeds(publish(registered(B), B, { parent: `${A}_1` }));
  });

  it('the most expensive batch (a reply on top of existing control and counter) stays within the read limit', async () => {
    await seed({
      [`users/${B}/commentSeq/${APPID}`]: seqDoc(4, `${B}_4`),
      [commentPath(`${A}_1`)]: commentDoc(A, { replies: 2, likes: 3 }),
      [`commentCounts/${APPID}`]: { count: 9 },
    });
    await assertSucceeds(publish(registered(B), B, { n: 5, parent: `${A}_1` }));
  });

  it('rejects a reply to a deleted or missing comment', async () => {
    await seedOneComment({ deleted: true, text: '' });
    const db = registered(B);
    await assertFails(publish(db, B, { parent: `${A}_1` }));
    await assertFails(publish(db, B, { parent: `${A}_9` }));
  });

  it('rejects a reply with a replies field or whose control names another parent', async () => {
    await seedOneComment();
    const db = registered(B);
    await assertFails(publish(db, B, { parent: `${A}_1`, data: { replies: 0 } }));
    await assertFails(
      publish(db, B, {
        parent: `${A}_1`,
        seq: { n: 1, lastId: `${B}_1`, lastParent: '', lastOp: 'create', lastAt: serverTimestamp(), lastCreateAt: serverTimestamp() },
      }),
    );
  });

  it('rejects a reply within 10 s of the previous post in the same game', async () => {
    await seed({
      [`users/${B}/commentSeq/${APPID}`]: seqDoc(1, `${B}_1`, '', 3_000),
      [commentPath(`${A}_1`)]: commentDoc(A),
      [commentPath(`${B}_1`)]: commentDoc(B),
      [`commentCounts/${APPID}`]: { count: 2 },
    });
    await assertFails(publish(registered(B), B, { n: 2, parent: `${A}_1` }));
  });
});

describe('soft delete', () => {
  it('the author deletes a comment: deleted true, text empty, counter -1, control notes it', async () => {
    await seedOneComment();
    await assertSucceeds(remove(registered(A), A, `${A}_1`));
  });

  it('the author deletes a reply: counter -1 and parent replies -1', async () => {
    await seedCommentWithReply();
    await assertSucceeds(remove(registered(B), B, `${B}_1`, `${A}_1`));
  });

  it('deleting a reply requires lowering the parent replies', async () => {
    await seedCommentWithReply();
    await assertFails(remove(registered(B), B, `${B}_1`, `${A}_1`, { parentReplies: null }));
  });

  it('deleting requires lowering the counter and noting it in the control document', async () => {
    await seedOneComment();
    const db = registered(A);
    await assertFails(remove(db, A, `${A}_1`, '', { count: null }));
    await assertFails(remove(db, A, `${A}_1`, '', { seq: null }));
    await assertFails(remove(db, A, `${A}_1`, '', { count: increment(-2) }));
  });

  it('the delete note cannot change n or lastCreateAt', async () => {
    await seedOneComment();
    const db = registered(A);
    await assertFails(
      remove(db, A, `${A}_1`, '', {
        seq: { n: 5, lastId: `${A}_1`, lastParent: '', lastOp: 'delete', lastAt: serverTimestamp() },
      }),
    );
    await assertFails(
      remove(db, A, `${A}_1`, '', {
        seq: { lastId: `${A}_1`, lastParent: '', lastOp: 'delete', lastAt: serverTimestamp(), lastCreateAt: past(999_000) },
      }),
    );
  });

  it('B cannot delete A\'s comment', async () => {
    await seedOneComment();
    await seed({ [`users/${B}/commentSeq/${APPID}`]: seqDoc(1, `${B}_1`) });
    await assertFails(remove(registered(B), B, `${A}_1`));
  });

  it('rejects changing the text without deleting, undeleting and other fields', async () => {
    await seedOneComment();
    const db = registered(A);
    await assertFails(remove(db, A, `${A}_1`, '', { data: { text: 'editado' } }));
    await assertFails(remove(db, A, `${A}_1`, '', { data: { deleted: true, text: 'x' } }));
    await assertFails(remove(db, A, `${A}_1`, '', { data: { deleted: true, text: '', username: 'otro' } }));
    await assertFails(updateAlone(db, commentPath(`${A}_1`), { text: 'editado' }));
  });

  it('a deleted comment cannot be undeleted', async () => {
    await seedOneComment({ deleted: true, text: '' });
    await seed({ [`commentCounts/${APPID}`]: { count: 0 } });
    const db = registered(A);
    await assertFails(remove(db, A, `${A}_1`, '', { data: { deleted: false, text: 'hola' }, count: increment(1) }));
    await assertFails(updateAlone(db, commentPath(`${A}_1`), { deleted: false }));
  });

  it('a comment document can never be deleted for real', async () => {
    await seedOneComment();
    await assertFails(deleteDoc(doc(registered(A), commentPath(`${A}_1`))));
  });
});

function updateAlone(db: Firestore, path: string, data: Record<string, unknown>) {
  const batch = writeBatch(db);
  batch.update(doc(db, path), data);
  return batch.commit();
}

describe('comment likes', () => {
  it('like and unlike a comment', async () => {
    await seedOneComment();
    const db = registered(B);
    await assertSucceeds(like(db, B, `${A}_1`));
    await assertSucceeds(unlike(db, B, `${A}_1`));
  });

  it('like and unlike a reply', async () => {
    await seedCommentWithReply();
    const db = registered(A);
    await assertSucceeds(like(db, A, `${A}_1`, `${B}_1`));
    await assertSucceeds(unlike(db, A, `${A}_1`, `${B}_1`));
  });

  it('rejects a double like', async () => {
    await seedOneComment();
    const db = registered(B);
    await like(db, B, `${A}_1`);
    await assertFails(like(db, B, `${A}_1`));
  });

  it('rejects a like without raising likes, and raising likes without a like', async () => {
    await seedCommentWithReply();
    const db = registered(B);
    await assertFails(like(db, B, `${A}_1`, '', { likes: null }));
    await assertFails(like(db, B, `${A}_1`, '', { likes: increment(2) }));
    await assertFails(like(db, B, `${A}_1`, '', { likeDoc: null }));
    await assertFails(like(db, A, `${A}_1`, `${B}_1`, { likeDoc: null }));
    await assertFails(like(db, A, `${A}_1`, `${B}_1`, { likes: null }));
  });

  it('rejects lowering likes without removing a like, and removing a like without lowering likes', async () => {
    await seedOneComment({ likes: 1 });
    await seed({ [`users/${B}/commentLikes/${likeKey(`${A}_1`)}`]: { appid: 730, cid: `${A}_1`, rid: '', likedAt: 1 } });
    await assertFails(unlike(registered(A), A, `${A}_1`, '', { deleteLike: false }));
    await assertFails(unlike(registered(B), B, `${A}_1`, '', { likes: null }));
  });

  it('rejects a like on a deleted comment or reply', async () => {
    await seedOneComment({ deleted: true, text: '' });
    await assertFails(like(registered(B), B, `${A}_1`));
    await seed({
      [commentPath(`${A}_2`)]: commentDoc(A, { replies: 0 }),
      [replyPath(`${A}_2`, `${B}_1`)]: replyDoc(B, { deleted: true, text: '' }),
    });
    await assertFails(like(registered(A), A, `${A}_2`, `${B}_1`));
  });

  it('rejects a key that does not match the fields', async () => {
    await seedCommentWithReply();
    const db = registered(B);
    await assertFails(like(db, B, `${A}_1`, '', { key: `${APPID}_${A}_2` }));
    await assertFails(like(db, B, `${A}_1`, '', { key: likeKey(`${A}_1`, `${B}_1`) }));
    await assertFails(
      like(db, B, `${A}_1`, '', { likeDoc: { appid: 999, cid: `${A}_1`, rid: '', likedAt: 1 } }),
    );
    await assertFails(
      like(db, B, `${A}_1`, '', { likeDoc: { appid: 730, cid: `${A}_1`, rid: '', likedAt: 1, extra: true } }),
    );
  });

  it('rejects an anonymous like and a like stored under another user', async () => {
    await seedOneComment();
    await assertFails(like(anonymous(), ANON, `${A}_1`));
    const db = registered(B);
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', A, 'commentLikes', likeKey(`${A}_1`)), { appid: 730, cid: `${A}_1`, rid: '', likedAt: 1 });
    batch.update(doc(db, commentPath(`${A}_1`)), { likes: increment(1) });
    await assertFails(batch.commit());
  });

  it('a like cannot be edited', async () => {
    await seedOneComment({ likes: 1 });
    await seed({ [`users/${B}/commentLikes/${likeKey(`${A}_1`)}`]: { appid: 730, cid: `${A}_1`, rid: '', likedAt: 1 } });
    await assertFails(
      setDoc(doc(registered(B), 'users', B, 'commentLikes', likeKey(`${A}_1`)), { appid: 730, cid: `${A}_1`, rid: '', likedAt: 5 }),
    );
  });
});

describe('reads', () => {
  it('comments, replies and commentCounts are public', async () => {
    await seedCommentWithReply();
    for (const db of [unauthenticated(), anonymous(), registered(B)]) {
      await assertSucceeds(getDoc(doc(db, commentPath(`${A}_1`))));
      await assertSucceeds(getDoc(doc(db, replyPath(`${A}_1`, `${B}_1`))));
      await assertSucceeds(getDoc(doc(db, 'commentCounts', APPID)));
    }
  });

  it('commentSeq and commentLikes are readable only by their owner', async () => {
    await seedOneComment();
    await seed({ [`users/${A}/commentLikes/${likeKey(`${A}_1`)}`]: { appid: 730, cid: `${A}_1`, rid: '', likedAt: 1 } });
    const own = registered(A);
    await assertSucceeds(getDoc(doc(own, 'users', A, 'commentSeq', APPID)));
    await assertSucceeds(getDoc(doc(own, 'users', A, 'commentLikes', likeKey(`${A}_1`))));
    for (const db of [unauthenticated(), registered(B)]) {
      await assertFails(getDoc(doc(db, 'users', A, 'commentSeq', APPID)));
      await assertFails(getDoc(doc(db, 'users', A, 'commentLikes', likeKey(`${A}_1`))));
    }
  });

  it('the control document cannot be written alone nor deleted', async () => {
    await seedOneComment();
    const db = registered(A);
    await assertFails(
      setDoc(seqRef(db, A), {
        n: 2, lastId: `${A}_2`, lastParent: '', lastOp: 'create', lastAt: serverTimestamp(), lastCreateAt: serverTimestamp(),
      }),
    );
    await assertFails(deleteDoc(seqRef(db, A)));
  });
});

describe('listing comments', () => {
  it('comments and replies are only listed in pages of up to 50', async () => {
    const db = unauthenticated();
    for (const path of ['games/10/comments', 'games/10/comments/c1/replies']) {
      await assertSucceeds(getDocs(query(collection(db, path), limit(20))));
      await assertSucceeds(getDocs(query(collection(db, path), limit(50))));
      await assertFails(getDocs(query(collection(db, path), limit(51))));
      await assertFails(getDocs(collection(db, path)));
    }
  });
});
