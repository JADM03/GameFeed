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
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const A = 'userA';
const B = 'userB';
const C = 'userC';
const MOD = 'userM';
const APPID = 730;
const CID = `${A}_1`;
const RID = `${A}_2`;
const CHAT = `${A}_${B}`;
const MID = `${A}_1`;
const NAMES: Record<string, string> = { [A]: 'ana', [B]: 'beto', [C]: 'carla', [MOD]: 'mod' };
const COMMENT = `games/${APPID}/comments/${CID}`;
const REPLY = `${COMMENT}/replies/${RID}`;
const MESSAGE = `chats/${CHAT}/messages/${MID}`;

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    // Own project so it can run in parallel with the other test files without sharing data.
    projectId: 'demo-gamefeed-reports',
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

const at = Timestamp.fromMillis(Date.now() - 60_000);
const reply = { uid: A, username: 'ana', text: 'respuesta', createdAt: at, likes: 0, deleted: false };
const comment = { ...reply, text: 'hola', replies: 1 };
const message = { from: A, kind: 'text', text: 'mensaje', game: null, createdAt: at };

beforeEach(async () => {
  await env.clearFirestore();
  const docs: Record<string, Record<string, unknown>> = {
    [COMMENT]: comment,
    [REPLY]: reply,
    [`commentCounts/${APPID}`]: { count: 2 },
    [MESSAGE]: message,
    [`chats/${CHAT}`]: { members: [A, B] },
    [`moderators/${MOD}`]: {},
  };
  for (const [uid, username] of Object.entries(NAMES)) docs[`profiles/${uid}`] = { username, createdAt: 1000 };
  await seed(docs);
});

async function seed(docs: Record<string, Record<string, unknown>>): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const [path, data] of Object.entries(docs)) await setDoc(doc(ctx.firestore(), path), data);
  });
}

function as(uid: string, verified = true): Firestore {
  return env
    .authenticatedContext(uid, { email_verified: verified, firebase: { sign_in_provider: 'password' } })
    .firestore();
}

type Opts = { id?: string; data?: Record<string, unknown>; reports?: unknown; rid?: string };

/** The report batch as the client writes it: the report and the comment's counter. */
function reportComment(db: Firestore, uid: string, opts: Opts = {}) {
  const rid = opts.rid ?? '';
  const batch = writeBatch(db);
  batch.set(doc(db, 'reports', opts.id ?? `c_${APPID}_${CID}${rid && `_${rid}`}__${uid}`), {
    kind: 'comment', appid: APPID, cid: CID, rid, author: A, username: 'ana', text: rid ? 'respuesta' : 'hola',
    reason: 'abuse', by: uid, createdAt: serverTimestamp(), ...opts.data,
  });
  if (opts.reports !== null) batch.update(doc(db, rid ? REPLY : COMMENT), { reports: opts.reports ?? increment(1) });
  return batch.commit();
}

function reportMessage(db: Firestore, uid: string, data: Record<string, unknown> = {}) {
  return setDoc(doc(db, 'reports', `m_${CHAT}_${MID}__${uid}`), {
    kind: 'message', chatId: CHAT, mid: MID, author: A, username: 'ana', text: 'mensaje',
    reason: 'spam', by: uid, createdAt: serverTimestamp(), ...data,
  });
}

describe('reporting a comment', () => {
  it('works for a comment and for a reply, once per person', async () => {
    await assertSucceeds(reportComment(as(B), B));
    await assertFails(reportComment(as(B), B));
    await assertSucceeds(reportComment(as(C), C));
    await assertSucceeds(reportComment(as(B), B, { rid: RID }));
  });
  it('needs a verified account and is not for your own comment', async () => {
    await assertFails(reportComment(as(B, false), B));
    await assertFails(reportComment(as(A), A));
  });
  it('must copy the real author, name and text', async () => {
    await assertFails(reportComment(as(B), B, { data: { author: C } }));
    await assertFails(reportComment(as(B), B, { data: { username: 'carla' } }));
    await assertFails(reportComment(as(B), B, { data: { text: 'otra cosa' } }));
  });
  it('only takes the known reasons, no extra fields, your own uid, the server time and the right id', async () => {
    await assertFails(reportComment(as(B), B, { data: { reason: 'because' } }));
    await assertFails(reportComment(as(B), B, { data: { note: 'x' } }));
    await assertFails(reportComment(as(B), B, { data: { by: C } }));
    await assertFails(reportComment(as(B), B, { data: { createdAt: at } }));
    await assertFails(reportComment(as(B), B, { id: 'whatever' }));
    await assertFails(reportComment(as(B), B, { id: `c_${APPID}_${CID}__${C}` }));
  });
  it('the counter and the report only move together, by one', async () => {
    await assertFails(reportComment(as(B), B, { reports: null }));
    await assertFails(reportComment(as(B), B, { reports: 3 }));
    await assertFails(updateDoc(doc(as(B), COMMENT), { reports: 1 }));
    await assertSucceeds(reportComment(as(B), B));
    await assertFails(updateDoc(doc(as(B), COMMENT), { reports: 2 }));
    await assertFails(updateDoc(doc(as(A), COMMENT), { reports: 0 }));
  });
  it('a deleted or reviewed comment takes no more reports', async () => {
    await seed({ [COMMENT]: { ...comment, deleted: true, text: '' } });
    await assertFails(reportComment(as(B), B, { data: { text: '' } }));
    await seed({ [COMMENT]: { ...comment, reviewed: true } });
    await assertFails(reportComment(as(B), B));
  });
});

describe('reporting a message', () => {
  it('works for the other member only', async () => {
    await assertSucceeds(reportMessage(as(B), B));
    await assertFails(reportMessage(as(B), B));
    await assertFails(reportMessage(as(C), C));
    await assertFails(reportMessage(as(A), A));
    await assertFails(reportMessage(as(B, false), B));
  });
  it('must copy the real author, name and text', async () => {
    await assertFails(reportMessage(as(B), B, { text: 'nunca lo dijo' }));
    await assertFails(reportMessage(as(B), B, { username: 'carla' }));
    await assertFails(reportMessage(as(B), B, { author: C }));
  });
});

describe('moderators', () => {
  const list = (db: Firestore) => getDocs(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(50)));
  /** The moderator's delete as the client writes it. */
  function erase(db: Firestore, rid = '') {
    const batch = writeBatch(db);
    batch.update(doc(db, rid ? REPLY : COMMENT), { deleted: true, text: '' });
    batch.update(doc(db, 'commentCounts', String(APPID)), { count: increment(-1) });
    if (rid) batch.update(doc(db, COMMENT), { replies: increment(-1) });
    batch.delete(doc(db, 'reports', `c_${APPID}_${CID}${rid && `_${rid}`}__${B}`));
    return batch.commit();
  }

  it('only they read and delete reports; nobody edits them', async () => {
    await reportComment(as(B), B);
    const id = `c_${APPID}_${CID}__${B}`;
    await assertSucceeds(list(as(MOD)));
    await assertFails(list(as(B)));
    await assertFails(getDoc(doc(as(B), 'reports', id)));
    await assertFails(deleteDoc(doc(as(B), 'reports', id)));
    await assertFails(updateDoc(doc(as(MOD), 'reports', id), { text: 'x' }));
    await assertSucceeds(deleteDoc(doc(as(MOD), 'reports', id)));
  });
  it('nobody becomes one from the app, and each person only sees their own document', async () => {
    await assertFails(setDoc(doc(as(B), 'moderators', B), {}));
    await assertFails(setDoc(doc(as(MOD), 'moderators', B), {}));
    await assertSucceeds(getDoc(doc(as(B), 'moderators', B)));
    await assertFails(getDoc(doc(as(B), 'moderators', MOD)));
    await assertFails(getDocs(collection(as(MOD), 'moderators')));
  });
  it('delete a comment or a reply of someone else', async () => {
    await reportComment(as(B), B, { rid: RID });
    await reportComment(as(B), B);
    await assertFails(erase(as(C)));
    await assertSucceeds(erase(as(MOD), RID));
    await assertSucceeds(erase(as(MOD)));
  });
  it('mark a comment as fine, and cannot rewrite it', async () => {
    await assertSucceeds(updateDoc(doc(as(MOD), COMMENT), { reviewed: true }));
    await assertFails(updateDoc(doc(as(B), COMMENT), { reviewed: true }));
    await assertFails(updateDoc(doc(as(MOD), COMMENT), { text: 'cambiado' }));
    await assertFails(updateDoc(doc(as(MOD), COMMENT), { deleted: true, text: '' }));
  });
  it('never read the conversation', async () => {
    await assertFails(getDoc(doc(as(MOD), MESSAGE)));
    await assertFails(getDoc(doc(as(MOD), 'chats', CHAT)));
  });
});
