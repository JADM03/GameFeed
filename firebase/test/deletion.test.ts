import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import {
  collection,
  collectionGroup,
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
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The app's own code runs here against the real rules, with this package's SDK and the signed-in test account.
let current: Firestore;
vi.mock('../../mobile/src/firebase/app', () => ({ getFirebase: () => ({ db: current }) }));
vi.mock('../../mobile/src/firebase/firestore', () => ({ firestore: () => sdk }));
import { firestoreAccountEraser } from '../../mobile/src/auth/accountEraser';

const A = 'userA';
const B = 'userB';
const AB = `${A}_${B}`;
const APPID = '730';
const NAMES: Record<string, string> = { [A]: 'ana', [B]: 'beto' };

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    // Own project so it can run in parallel with the other test files without sharing data.
    projectId: 'demo-gamefeed-deletion',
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

type Docs = Record<string, Record<string, unknown>>;

beforeEach(async () => {
  await env.clearFirestore();
  const docs: Docs = {};
  for (const [uid, name] of Object.entries(NAMES)) {
    docs[`usernames/${name}`] = { uid };
    docs[`profiles/${uid}`] = { username: name, createdAt: 1000 };
  }
  await seed(docs);
});

function as(uid: string, verified = true): Firestore {
  return env
    .authenticatedContext(uid, { email_verified: verified, firebase: { sign_in_provider: 'password' } })
    .firestore() as unknown as Firestore;
}

/** Writes documents bypassing the rules. */
async function seed(docs: Docs): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [path, data] of Object.entries(docs)) await setDoc(doc(db, path), data);
  });
}

/** Reads a document bypassing the rules; undefined when it does not exist. */
async function read(path: string): Promise<Record<string, unknown> | undefined> {
  let data: Record<string, unknown> | undefined;
  await env.withSecurityRulesDisabled(async (ctx) => {
    data = (await getDoc(doc(ctx.firestore(), path))).data();
  });
  return data;
}

async function idsIn(path: string): Promise<string[]> {
  let ids: string[] = [];
  await env.withSecurityRulesDisabled(async (ctx) => {
    ids = (await getDocs(collection(ctx.firestore(), path))).docs.map((d) => d.id);
  });
  return ids;
}

const past = (ms: number) => Timestamp.fromMillis(Date.now() - ms);

const post = (uid: string, extra: Record<string, unknown> = {}) => ({
  uid, username: NAMES[uid], text: 'hola', createdAt: past(60_000), likes: 0, deleted: false, ...extra,
});
const control = (n: number, uid = A) => ({
  n, lastId: `${uid}_${n}`, lastParent: '', lastOp: 'create', lastAt: past(60_000), lastCreateAt: past(60_000),
});
const message = (from: string, text = 'hola') => ({ from, kind: 'text', text, game: null, createdAt: past(60_000) });
const chat = (extra: Record<string, unknown> = {}) => ({
  members: [A, B], seq: { [A]: 1, [B]: 1 }, lastMid: `${A}_1`, lastText: 'secreto', lastKind: 'text', lastFrom: A,
  lastAt: past(60_000), sentAt: { [A]: past(60_000), [B]: past(60_000) }, createdAt: past(120_000), ...extra,
});

/** What the app does first: the name and the profile go together. */
function dropProfile(db: Firestore, uid = A) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'profiles', uid));
  batch.delete(doc(db, 'usernames', NAMES[uid]));
  return batch.commit();
}

describe('name and profile', () => {
  it('go together, and the name is free afterwards', async () => {
    await assertSucceeds(dropProfile(as(A)));
    expect(await read('usernames/ana')).toBeUndefined();
    const db = as(B);
    const batch = writeBatch(db);
    batch.set(doc(db, 'usernames', 'ana'), { uid: B });
    batch.delete(doc(db, 'usernames', 'beto'));
    batch.set(doc(db, 'profiles', B), { username: 'ana', createdAt: 1000 });
    await assertSucceeds(batch.commit());
  });

  it('cannot go one without the other', async () => {
    await assertFails(deleteDoc(doc(as(A), 'profiles', A)));
    await assertFails(deleteDoc(doc(as(A), 'usernames', 'ana')));
  });

  it("cannot be somebody else's", async () => {
    await assertFails(dropProfile(as(A), B));
  });
});

describe('what only opens once the profile is gone', () => {
  beforeEach(() => seed({
    [`chats/${AB}`]: chat(),
    [`chats/${AB}/messages/${A}_1`]: message(A, 'secreto'),
    [`chats/${AB}/messages/${B}_1`]: message(B),
    [`games/${APPID}/comments/${A}_1`]: post(A, { replies: 0 }),
    [`games/${APPID}/comments/${A}_2`]: post(A, { replies: 0, deleted: true, text: '' }),
    [`commentCounts/${APPID}`]: { count: 1 },
    [`users/${A}/commentSeq/${APPID}`]: control(2),
  }));

  const eraseComment = (db: Firestore, change: Record<string, unknown>) => {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', A, 'commentSeq', APPID), {
      lastId: `${A}_1`, lastParent: '', lastOp: 'delete', lastAt: serverTimestamp(),
    });
    batch.update(doc(db, 'games', APPID, 'comments', `${A}_1`), change);
    batch.update(doc(db, 'commentCounts', APPID), { count: increment(-1) });
    return batch.commit();
  };

  it('own messages', async () => {
    const mine = (db: Firestore) => doc(db, 'chats', AB, 'messages', `${A}_1`);
    await assertFails(deleteDoc(mine(as(A))));
    await dropProfile(as(A));
    await assertFails(deleteDoc(doc(as(A), 'chats', AB, 'messages', `${B}_1`)));
    await assertFails(deleteDoc(mine(as(B))));
    await assertSucceeds(deleteDoc(mine(as(A))));
  });

  it('the preview of the chat, only when it is of an own message', async () => {
    const clear = (db: Firestore) => updateDoc(doc(db, 'chats', AB), { lastText: '' });
    await assertFails(clear(as(A)));
    await dropProfile(as(A));
    await assertFails(updateDoc(doc(as(A), 'chats', AB), { lastText: 'otra cosa' }));
    await assertFails(clear(as(B)));
    await assertSucceeds(clear(as(A)));
    await seed({ [`chats/${AB}`]: chat({ lastFrom: B, lastMid: `${B}_1` }) });
    await assertFails(clear(as(A)));
  });

  it('the name of a comment', async () => {
    await assertFails(eraseComment(as(A), { deleted: true, text: '', username: '' }));
    await dropProfile(as(A));
    await assertFails(eraseComment(as(A), { deleted: true, text: '', username: 'beto' }));
    await assertSucceeds(eraseComment(as(A), { deleted: true, text: '', username: '' }));
  });

  it('the name of a comment that was already deleted', async () => {
    const clear = (db: Firestore, id: string, username = '') => updateDoc(doc(db, 'games', APPID, 'comments', id), { username });
    await assertFails(clear(as(A), `${A}_2`));
    await dropProfile(as(A));
    await assertFails(clear(as(A), `${A}_1`)); // still visible: it has to be deleted, counters included
    await assertFails(clear(as(A), `${A}_2`, 'x'));
    await assertFails(clear(as(B), `${A}_2`));
    await assertSucceeds(clear(as(A), `${A}_2`));
  });

  it('the control document of the comments', async () => {
    const mine = (db: Firestore) => doc(db, 'users', A, 'commentSeq', APPID);
    await assertFails(deleteDoc(mine(as(A))));
    await dropProfile(as(A));
    await assertFails(deleteDoc(mine(as(B))));
    await assertSucceeds(deleteDoc(mine(as(A))));
  });

  it('nothing for an account without a verified email', async () => {
    await dropProfile(as(A));
    await assertFails(deleteDoc(doc(as(A, false), 'chats', AB, 'messages', `${A}_1`)));
  });
});

describe('writing to a deleted account', () => {
  it('is refused', async () => {
    await seed({ [`chats/${AB}`]: chat() });
    const send = (db: Firestore) => {
      const batch = writeBatch(db);
      batch.set(doc(db, 'chats', AB, 'messages', `${B}_2`), {
        from: B, kind: 'text', text: 'hola?', game: null, createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'chats', AB), {
        seq: { [B]: 2 }, lastMid: `${B}_2`, lastText: 'hola?', lastKind: 'text', lastFrom: B,
        lastAt: serverTimestamp(), sentAt: { [B]: serverTimestamp() },
      }, { merge: true });
      return batch.commit();
    };
    await dropProfile(as(A));
    await assertFails(send(as(B)));
    await seed({ [`profiles/${A}`]: { username: 'ana', createdAt: 1 } });
    await assertSucceeds(send(as(B)));
  });
});

describe('own replies of every game', () => {
  const mine = (db: Firestore, uid: string, max = 50) =>
    getDocs(query(collectionGroup(db, 'replies'), where('uid', '==', uid), limit(max)));

  it('can be listed by their author, in pages', async () => {
    await seed({
      [`games/${APPID}/comments/${B}_1/replies/${A}_1`]: post(A),
      [`games/570/comments/${B}_1/replies/${A}_1`]: post(A),
      [`games/570/comments/${B}_1/replies/${B}_2`]: post(B),
    });
    expect((await assertSucceeds(mine(as(A), A))).size).toBe(2);
    await assertFails(mine(as(A), B));
    await assertFails(mine(as(A), A, 51));
  });
});

describe('the whole deletion, with the code of the app', () => {
  /** A has used everything; B talked to A, replied and liked. */
  const life = (): Docs => ({
    [`games/${APPID}/comments/${A}_1`]: post(A, { replies: 1, likes: 1 }),
    [`games/${APPID}/comments/${A}_1/replies/${B}_1`]: post(B, { likes: 1 }),
    [`games/${APPID}/comments/${B}_2`]: post(B, { replies: 2, likes: 1 }),
    [`games/${APPID}/comments/${B}_2/replies/${A}_2`]: post(A),
    [`games/${APPID}/comments/${B}_2/replies/${A}_3`]: post(A, { deleted: true, text: '' }),
    [`games/${APPID}/comments/${A}_4`]: post(A, { replies: 0, deleted: true, text: '' }),
    'games/570/comments/userA_1': post(A, { replies: 0 }),
    [`commentCounts/${APPID}`]: { count: 4 },
    'commentCounts/570': { count: 1 },
    [`users/${A}/commentSeq/${APPID}`]: control(4),
    [`users/${A}/commentSeq/570`]: control(1),
    [`users/${A}/commentLikes/${APPID}_${B}_2`]: { appid: 730, cid: `${B}_2`, rid: '', likedAt: 1 },
    [`users/${A}/commentLikes/${APPID}_${A}_1_${B}_1`]: { appid: 730, cid: `${A}_1`, rid: `${B}_1`, likedAt: 1 },
    [`users/${A}/likes/730`]: { appid: 730, likedAt: 1 },
    [`users/${A}/likes/570`]: { appid: 570, likedAt: 1 },
    [`users/${B}/likes/730`]: { appid: 730, likedAt: 1 },
    'likeCounts/730': { count: 2 },
    'likeCounts/570': { count: 1 },
    [`chats/${AB}`]: chat({ seq: { [A]: 30, [B]: 1 }, lastMid: `${A}_30` }),
    ...Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`chats/${AB}/messages/${A}_${i + 1}`, message(A)])),
    [`chats/${AB}/messages/${B}_1`]: message(B, 'mío'),
    [`users/${A}`]: { region: 'es', updatedAt: 1 },
    [`users/${A}/cart/730`]: { appid: 730 },
    [`users/${A}/saved/730`]: { appid: 730 },
    [`users/${A}/folders/f1`]: { id: 'f1' },
    [`users/${A}/blocks/otro`]: { blockedAt: past(1) },
    [`users/${B}`]: { region: 'us', updatedAt: 1 },
    [`users/${B}/cart/730`]: { appid: 730 },
  });

  async function expectGone() {
    for (const path of ['profiles/userA', 'usernames/ana', `users/${A}`]) expect(await read(path)).toBeUndefined();
    for (const name of ['cart', 'saved', 'folders', 'blocks', 'likes', 'commentLikes', 'commentSeq']) {
      expect(await idsIn(`users/${A}/${name}`)).toEqual([]);
    }
    for (const path of [
      `games/${APPID}/comments/${A}_1`, `games/${APPID}/comments/${A}_4`, 'games/570/comments/userA_1',
      `games/${APPID}/comments/${B}_2/replies/${A}_2`, `games/${APPID}/comments/${B}_2/replies/${A}_3`,
    ]) expect(await read(path)).toMatchObject({ deleted: true, text: '', username: '' });
    expect(await idsIn(`chats/${AB}/messages`)).toEqual([`${B}_1`]);
    expect(await read(`chats/${AB}`)).toMatchObject({ lastText: '' });
  }

  it('erases what is of A and leaves the rest as it was', async () => {
    await seed(life());
    current = as(A);
    const progress: [number, number][] = [];
    await firestoreAccountEraser().erase(A, (done, total) => progress.push([done, total]));
    await expectGone();
    expect(progress.at(-1)![0]).toBe(progress.at(-1)![1]);
    expect(await read(`games/${APPID}/comments/${B}_2`)).toMatchObject({ text: 'hola', username: 'beto', likes: 0, replies: 1 });
    expect(await read(`games/${APPID}/comments/${A}_1/replies/${B}_1`)).toMatchObject({ text: 'hola', username: 'beto', likes: 0 });
    expect(await read(`commentCounts/${APPID}`)).toEqual({ count: 2 });
    expect(await read('commentCounts/570')).toEqual({ count: 0 });
    expect(await read('likeCounts/730')).toEqual({ count: 1 });
    expect(await read('likeCounts/570')).toEqual({ count: 0 });
    expect(await read(`users/${B}/cart/730`)).toEqual({ appid: 730 });
    expect(await read('profiles/userB')).toBeDefined();
  });

  it('can be repeated after stopping halfway, and once done', async () => {
    await seed(life());
    current = as(A);
    await dropProfile(current);
    await deleteDoc(doc(current, 'chats', AB, 'messages', `${A}_7`));
    await firestoreAccountEraser().erase(A);
    await expectGone();
    await firestoreAccountEraser().erase(A);
    await expectGone();
  });

  it('works for an account that never verified its email', async () => {
    await seed({ 'users/userC': { region: 'es', updatedAt: 1 }, 'users/userC/cart/730': { appid: 730 } });
    current = as('userC', false);
    await firestoreAccountEraser().erase('userC');
    expect(await read('users/userC')).toBeUndefined();
    expect(await idsIn('users/userC/cart')).toEqual([]);
  });
});
