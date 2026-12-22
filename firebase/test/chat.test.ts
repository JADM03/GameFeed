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
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const A = 'userA';
const B = 'userB';
// C is registered but has no profile, so nobody can open a chat with C.
const C = 'userC';
const ANON = 'anonUser';
const NAMES: Record<string, string> = { [A]: 'ana', [B]: 'beto', [ANON]: 'anon_x' };

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    // Own project so it can run in parallel with the other test files without sharing data.
    projectId: 'demo-gamefeed-chat',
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

const chatIdOf = (x: string, y: string) => (x < y ? `${x}_${y}` : `${y}_${x}`);
const AB = chatIdOf(A, B);

const STEAM_CDN = 'https://shared.akamai.steamstatic.com/';
type Game = { appid: unknown; name: unknown; image: unknown };
const GAME: Game = { appid: 730, name: 'Counter-Strike 2', image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/730/header.jpg' };

type SendOpts = {
  chatId?: string;
  /** New seq value for the sender; the message id is {from}_{n}. */
  n?: number;
  mid?: string;
  /** Adds members and createdAt, as the client does when the chat does not exist yet. */
  create?: boolean;
  members?: string[];
  /** Fields merged over the message; null leaves the message out of the batch. */
  message?: Record<string, unknown> | null;
  /** Fields left out of the message. */
  omit?: string[];
  /** Fields merged over the chat write; null leaves the chat out of the batch. */
  chat?: Record<string, unknown> | null;
};

/** The send batch as the client writes it: the message plus the chat set with merge. */
function send(db: Firestore, from: string, to: string, opts: SendOpts = {}) {
  const chatId = opts.chatId ?? chatIdOf(from, to);
  const n = opts.n ?? 1;
  const mid = opts.mid ?? `${from}_${n}`;
  const message: Record<string, unknown> = {
    from,
    kind: 'text',
    text: 'hola',
    game: null,
    createdAt: serverTimestamp(),
    ...opts.message,
  };
  for (const key of opts.omit ?? []) delete message[key];
  const preview = message.kind === 'game' ? (message.game as Game | null)?.name : message.text;
  const create = opts.create ?? n === 1;
  const chat: Record<string, unknown> = {
    seq: { [from]: n },
    lastMid: mid,
    lastText: preview,
    lastKind: message.kind,
    lastFrom: from,
    lastAt: serverTimestamp(),
    sentAt: { [from]: serverTimestamp() },
    ...(create
      ? { members: opts.members ?? [from, to].sort(), createdAt: serverTimestamp() }
      : {}),
    ...opts.chat,
  };
  const batch = writeBatch(db);
  if (opts.message !== null) {
    batch.set(doc(db, 'chats', chatId, 'messages', mid), message);
  }
  if (opts.chat !== null) {
    batch.set(doc(db, 'chats', chatId), chat, { merge: true });
  }
  return batch.commit();
}

function messageDoc(from: string, extra: Record<string, unknown> = {}) {
  return { from, kind: 'text', text: 'hola', game: null, createdAt: past(60_000), ...extra };
}

/**
 * Chat A_B where A has sent `n` messages (the last one `agoMs` ago, default long
 * ago) and B none; every message document is seeded too.
 */
async function seedChat(n = 1, agoMs = 60_000, extra: Record<string, unknown> = {}) {
  const docs: Record<string, Record<string, unknown>> = {
    [`chats/${AB}`]: {
      members: [A, B],
      seq: { [A]: n },
      lastMid: `${A}_${n}`,
      lastText: 'hola',
      lastKind: 'text',
      lastFrom: A,
      lastAt: past(agoMs),
      sentAt: { [A]: past(agoMs) },
      createdAt: past(120_000),
      ...extra,
    },
  };
  for (let i = 1; i <= n; i++) docs[`chats/${AB}/messages/${A}_${i}`] = messageDoc(A);
  await seed(docs);
}

describe('creating a chat with its first message', () => {
  it('first send creates the chat and A_1 with seq.A == 1 (worst batch, within 20 accesses)', async () => {
    await assertSucceeds(send(registered(A), A, B));
  });

  it('the other member can also start it (B_1 in A_B)', async () => {
    await assertSucceeds(send(registered(B), B, A));
  });

  it('first send of a game passes', async () => {
    await assertSucceeds(send(registered(A), A, B, { message: { kind: 'game', text: '', game: GAME } }));
  });

  it('rejects an id in the wrong order (B_A)', async () => {
    await assertFails(send(registered(A), A, B, { chatId: `${B}_${A}`, members: [B, A] }));
    await assertFails(send(registered(A), A, B, { chatId: `${B}_${A}`, members: [A, B] }));
  });

  it('rejects members that do not match the id', async () => {
    await assertFails(send(registered(A), A, B, { members: [A, C] }));
  });

  it('rejects repeated members (A_A)', async () => {
    await assertFails(send(registered(A), A, A, { chatId: `${A}_${A}`, members: [A, A] }));
  });

  it('rejects a chat with someone who has no profile', async () => {
    await assertFails(send(registered(A), A, C));
  });

  it('rejects a chat between two other people', async () => {
    await assertFails(send(registered(A), B, ANON, { chatId: chatIdOf(B, ANON) }));
  });

  it('unverified account cannot create a chat', async () => {
    await assertFails(send(unverified(A), A, B));
  });

  it('rejects an anonymous sender', async () => {
    await assertFails(send(anonymous(), ANON, B));
  });

  it('rejects a chat created without its message', async () => {
    await assertFails(send(registered(A), A, B, { message: null }));
  });

  it('rejects a message without its chat', async () => {
    await assertFails(send(registered(A), A, B, { chat: null }));
  });

  it('rejects a first message that is not n == 1', async () => {
    await assertFails(send(registered(A), A, B, { n: 2, create: true }));
  });

  it('rejects createdAt that is not the server time', async () => {
    await assertFails(send(registered(A), A, B, { chat: { createdAt: past(1000) } }));
  });

  it('rejects readAt or extra fields on create', async () => {
    await assertFails(send(registered(A), A, B, { chat: { readAt: { [A]: serverTimestamp() } } }));
    await assertFails(send(registered(A), A, B, { chat: { names: { [A]: 'ana' } } }));
  });

  it('rejects seq or sentAt for the other member on create', async () => {
    await assertFails(send(registered(A), A, B, { chat: { seq: { [A]: 1, [B]: 1 } } }));
    await assertFails(
      send(registered(A), A, B, { chat: { sentAt: { [A]: serverTimestamp(), [B]: serverTimestamp() } } }),
    );
  });
});

describe('reading chats and messages', () => {
  it('a member can get a chat that does not exist yet', async () => {
    await assertSucceeds(getDoc(doc(registered(A), 'chats', AB)));
    await assertSucceeds(getDoc(doc(registered(B), 'chats', AB)));
  });

  it('a non-member cannot get it, existing or not', async () => {
    await assertFails(getDoc(doc(registered(C), 'chats', AB)));
    await seedChat();
    await assertFails(getDoc(doc(registered(C), 'chats', AB)));
    await assertSucceeds(getDoc(doc(registered(A), 'chats', AB)));
  });

  it('only members read messages', async () => {
    await seedChat();
    await assertSucceeds(getDoc(doc(registered(B), 'chats', AB, 'messages', `${A}_1`)));
    await assertSucceeds(getDocs(collection(registered(B), 'chats', AB, 'messages')));
    await assertFails(getDoc(doc(registered(C), 'chats', AB, 'messages', `${A}_1`)));
    await assertFails(getDocs(collection(registered(C), 'chats', AB, 'messages')));
  });

  it('the inbox query on your own uid is allowed', async () => {
    await seedChat();
    const db = registered(A);
    await assertSucceeds(
      getDocs(query(collection(db, 'chats'), where('members', 'array-contains', A), orderBy('lastAt', 'desc'))),
    );
  });

  it('querying someone else\'s inbox or every chat is rejected', async () => {
    await seedChat();
    const db = registered(C);
    await assertFails(
      getDocs(query(collection(db, 'chats'), where('members', 'array-contains', A), orderBy('lastAt', 'desc'))),
    );
    await assertFails(getDocs(collection(db, 'chats')));
  });
});

describe('sending into an existing chat', () => {
  it('second send A_2 with seq.A == 2 passes', async () => {
    await seedChat(1);
    await assertSucceeds(send(registered(A), A, B, { n: 2 }));
  });

  it('the other member\'s first send (B_1) into the chat passes', async () => {
    await seedChat(1);
    await assertSucceeds(send(registered(B), B, A, { n: 1, create: false }));
  });

  it('rejects skipping a number (A_3 after A_1)', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 3 }));
  });

  it('rejects a message id that does not match seq', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 2, mid: `${A}_5` }));
  });

  it('rejects a message from someone else', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 2, message: { from: B } }));
  });

  it('rejects writing as B (seq.B, lastFrom B) while signed in as A', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), B, A, { n: 1, create: false }));
  });

  it('rejects resending A_2 once it exists (retry after the server applied it)', async () => {
    await seedChat(2);
    await assertFails(send(registered(A), A, B, { n: 2 }));
  });

  it('rejects a non-member writing into the chat', async () => {
    await seedChat(1);
    await assertFails(send(registered(C), C, A, { chatId: AB, n: 1, create: false }));
  });

  it('rejects changing members or createdAt', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 2, chat: { createdAt: serverTimestamp() } }));
    await assertFails(send(registered(A), A, B, { n: 2, chat: { members: [A, C] } }));
  });

  it('rejects touching the other member\'s seq, sentAt or readAt in a send', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 2, chat: { seq: { [A]: 2, [B]: 7 } } }));
    await assertFails(
      send(registered(A), A, B, { n: 2, chat: { sentAt: { [A]: serverTimestamp(), [B]: serverTimestamp() } } }),
    );
    await assertFails(send(registered(A), A, B, { n: 2, chat: { readAt: { [A]: serverTimestamp() } } }));
  });

  it('rejects extra keys in seq or sentAt', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 2, chat: { seq: { [A]: 2, [C]: 1 } } }));
    await assertFails(
      send(registered(A), A, B, { n: 2, chat: { sentAt: { [A]: serverTimestamp(), [C]: serverTimestamp() } } }),
    );
  });

  it('rejects lastAt or sentAt that is not the server time', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 2, chat: { lastAt: past(10) } }));
    await assertFails(send(registered(A), A, B, { n: 2, chat: { sentAt: { [A]: past(10) } } }));
    await assertFails(send(registered(A), A, B, { n: 2, message: { createdAt: past(10) } }));
  });
});

describe('the chat preview always comes from a real message', () => {
  it('rejects moving lastText, lastAt and lastMid without a message', async () => {
    await seedChat(1);
    await assertFails(
      updateDoc(doc(registered(A), 'chats', AB), {
        lastText: 'falso',
        lastAt: serverTimestamp(),
        lastMid: `${A}_1`,
      }),
    );
    await assertFails(send(registered(A), A, B, { n: 2, message: null }));
  });

  it('rejects a chat pointing at an old message', async () => {
    await seedChat(2);
    await assertFails(send(registered(A), A, B, { n: 2, create: false, message: null, chat: { seq: { [A]: 3 } } }));
  });

  it('rejects moving the chat onto a message that already existed before this batch', async () => {
    await seedChat(1);
    await seed({ [`chats/${AB}/messages/${A}_2`]: messageDoc(A) });
    await assertFails(send(registered(A), A, B, { n: 2, message: null }));
  });

  it('rejects a preview that differs from the message text', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 2, chat: { lastText: 'otro' } }));
  });

  it('rejects lastKind or lastFrom that differ from the message', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 2, chat: { lastKind: 'game' } }));
    await assertFails(send(registered(A), A, B, { n: 2, chat: { lastFrom: B } }));
  });

  it('a game with lastText == game.name passes', async () => {
    await seedChat(1);
    await assertSucceeds(send(registered(A), A, B, { n: 2, message: { kind: 'game', text: '', game: GAME } }));
  });

  it('rejects a game whose preview is not its name', async () => {
    await seedChat(1);
    await assertFails(
      send(registered(A), A, B, { n: 2, message: { kind: 'game', text: '', game: GAME }, chat: { lastText: 'x' } }),
    );
  });

  it('rejects malformed games', async () => {
    await seedChat(1);
    const bad: Array<Record<string, unknown>> = [
      { ...GAME, appid: 730.5 },
      { ...GAME, appid: '730' },
      { ...GAME, name: '' },
      { ...GAME, name: 'x'.repeat(201) },
      { ...GAME, image: 'http://shared.akamai.steamstatic.com/730.jpg' },
      { ...GAME, image: STEAM_CDN + 'x'.repeat(501 - STEAM_CDN.length) },
      { ...GAME, extra: true },
      { appid: 730, name: 'CS2' },
    ];
    for (const game of bad) {
      await assertFails(send(registered(A), A, B, { n: 2, message: { kind: 'game', text: '', game } }));
    }
  });

  it('only takes game images from the Steam CDN', async () => {
    await seedChat(1);
    const outside = [
      'https://cdn.example.com/730.jpg',
      'https://steamstatic.com.example.com/730.jpg',
      'https://notsteamstatic.com/730.jpg',
      'https://example.com/steamstatic.com/730.jpg',
      'https://user@example.com/.steamstatic.com/730.jpg',
      'https://shared.akamai.steamstatic.com',
    ];
    for (const image of outside) {
      await assertFails(send(registered(A), A, B, { n: 2, message: { kind: 'game', text: '', game: { ...GAME, image } } }));
    }
    const image = 'https://cdn.cloudflare.steamstatic.com/steam/apps/730/header.jpg';
    await assertSucceeds(send(registered(A), A, B, { n: 2, message: { kind: 'game', text: '', game: { ...GAME, image } } }));
  });

  it('a game name of 200 characters and an image of 500 pass', async () => {
    await seedChat(1);
    const game = { ...GAME, name: 'x'.repeat(200), image: STEAM_CDN + 'x'.repeat(500 - STEAM_CDN.length) };
    await assertSucceeds(send(registered(A), A, B, { n: 2, message: { kind: 'game', text: '', game } }));
  });

  it('rejects a game with text, a text with a game and an unknown kind', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 2, message: { kind: 'game', text: 'hola', game: GAME } }));
    await assertFails(send(registered(A), A, B, { n: 2, message: { kind: 'text', text: 'hola', game: GAME } }));
    await assertFails(send(registered(A), A, B, { n: 2, message: { kind: 'image' } }));
  });

  it('rejects extra or missing message fields', async () => {
    await seedChat(1);
    await assertFails(send(registered(A), A, B, { n: 2, message: { extra: 1 } }));
    await assertFails(send(registered(A), A, B, { n: 2, omit: ['game'] }));
  });
});

describe('text length', () => {
  it('1000 characters pass', async () => {
    await assertSucceeds(send(registered(A), A, B, { message: { text: 'x'.repeat(1000) } }));
  });

  it('1001 characters fail', async () => {
    await assertFails(send(registered(A), A, B, { message: { text: 'x'.repeat(1001) } }));
  });

  it('empty or whitespace-only text fails', async () => {
    await assertFails(send(registered(A), A, B, { message: { text: '' } }));
    await assertFails(send(registered(A), A, B, { message: { text: '   ' } }));
  });
});

describe('one second between sends', () => {
  it('two batches in a row from the same sender: the second fails', async () => {
    const db = registered(A);
    await assertSucceeds(send(db, A, B));
    await assertFails(send(db, A, B, { n: 2 }));
  });

  it('a send half a second after the previous one fails', async () => {
    await seedChat(1, 500);
    await assertFails(send(registered(A), A, B, { n: 2 }));
  });

  it('a send two seconds after the previous one passes', async () => {
    await seedChat(1, 2_000);
    await assertSucceeds(send(registered(A), A, B, { n: 2 }));
  });

  it('the gap is per sender: B can answer right after A', async () => {
    await assertSucceeds(send(registered(A), A, B));
    await assertSucceeds(send(registered(B), B, A, { create: false }));
  });
});

describe('blocking', () => {
  it('if B blocked A, A cannot send', async () => {
    await seed({ [`users/${B}/blocks/${A}`]: { blockedAt: past(1000) } });
    await assertFails(send(registered(A), A, B));
  });

  it('if A blocked B, A cannot send either', async () => {
    await seed({ [`users/${A}/blocks/${B}`]: { blockedAt: past(1000) } });
    await assertFails(send(registered(A), A, B));
  });

  it('a block also stops sends into an existing chat', async () => {
    await seedChat(1);
    await seed({ [`users/${A}/blocks/${B}`]: { blockedAt: past(1000) } });
    await assertFails(send(registered(B), B, A, { create: false }));
    await assertFails(send(registered(A), A, B, { n: 2 }));
  });

  it('a block of someone else does not matter', async () => {
    await seed({ [`users/${A}/blocks/${C}`]: { blockedAt: past(1000) } });
    await assertSucceeds(send(registered(A), A, B));
  });
});

describe('marking as read', () => {
  it('setting only readAt.A to the server time passes', async () => {
    await seedChat(1);
    await assertSucceeds(
      setDoc(doc(registered(B), 'chats', AB), { readAt: { [B]: serverTimestamp() } }, { merge: true }),
    );
    await assertSucceeds(
      setDoc(doc(registered(A), 'chats', AB), { readAt: { [A]: serverTimestamp() } }, { merge: true }),
    );
  });

  it('rejects touching readAt of the other member', async () => {
    await seedChat(1);
    await assertFails(
      setDoc(doc(registered(A), 'chats', AB), { readAt: { [B]: serverTimestamp() } }, { merge: true }),
    );
  });

  it('rejects a readAt that is not the server time', async () => {
    await seedChat(1);
    await assertFails(setDoc(doc(registered(A), 'chats', AB), { readAt: { [A]: past(10) } }, { merge: true }));
  });

  it('rejects touching any other field together with readAt', async () => {
    await seedChat(1);
    await assertFails(
      setDoc(
        doc(registered(A), 'chats', AB),
        { readAt: { [A]: serverTimestamp() }, lastText: 'otro' },
        { merge: true },
      ),
    );
  });

  it('rejects extra keys in readAt', async () => {
    await seedChat(1, 60_000, { readAt: { [B]: past(30_000) } });
    await assertFails(
      setDoc(
        doc(registered(A), 'chats', AB),
        { readAt: { [A]: serverTimestamp(), [C]: serverTimestamp() } },
        { merge: true },
      ),
    );
  });

  it('rejects a non-member or an anonymous user marking it read', async () => {
    await seedChat(1);
    await assertFails(
      setDoc(doc(registered(C), 'chats', AB), { readAt: { [C]: serverTimestamp() } }, { merge: true }),
    );
    await assertFails(
      setDoc(doc(anonymous(), 'chats', AB), { readAt: { [ANON]: serverTimestamp() } }, { merge: true }),
    );
  });

  it('rejects creating a chat just to mark it read', async () => {
    await assertFails(
      setDoc(doc(registered(A), 'chats', AB), { readAt: { [A]: serverTimestamp() } }, { merge: true }),
    );
  });
});

describe('nothing is edited or deleted', () => {
  it('rejects deleting a chat or a message', async () => {
    await seedChat(1);
    await assertFails(deleteDoc(doc(registered(A), 'chats', AB)));
    await assertFails(deleteDoc(doc(registered(A), 'chats', AB, 'messages', `${A}_1`)));
  });

  it('rejects editing a message', async () => {
    await seedChat(1);
    await assertFails(updateDoc(doc(registered(A), 'chats', AB, 'messages', `${A}_1`), { text: 'editado' }));
  });
});

describe('users/{uid}/blocks', () => {
  it('the owner creates, reads and deletes a block', async () => {
    const db = registered(A);
    const ref = doc(db, 'users', A, 'blocks', B);
    await assertSucceeds(setDoc(ref, { blockedAt: serverTimestamp() }));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(getDocs(collection(db, 'users', A, 'blocks')));
    await assertSucceeds(deleteDoc(ref));
  });

  it('the blocked person cannot read it', async () => {
    await seed({ [`users/${A}/blocks/${B}`]: { blockedAt: past(1000) } });
    await assertFails(getDoc(doc(registered(B), 'users', A, 'blocks', B)));
    await assertFails(getDocs(collection(registered(B), 'users', A, 'blocks')));
  });

  it('an anonymous user cannot create a block', async () => {
    await assertFails(setDoc(doc(anonymous(), 'users', ANON, 'blocks', B), { blockedAt: serverTimestamp() }));
  });

  it('nobody writes someone else\'s blocks', async () => {
    await assertFails(setDoc(doc(registered(B), 'users', A, 'blocks', B), { blockedAt: serverTimestamp() }));
    await seed({ [`users/${A}/blocks/${B}`]: { blockedAt: past(1000) } });
    await assertFails(deleteDoc(doc(registered(B), 'users', A, 'blocks', B)));
  });

  it('rejects a malformed block or blocking yourself', async () => {
    const db = registered(A);
    await assertFails(setDoc(doc(db, 'users', A, 'blocks', B), { blockedAt: past(10) }));
    await assertFails(setDoc(doc(db, 'users', A, 'blocks', B), { blockedAt: serverTimestamp(), why: 'x' }));
    await assertFails(setDoc(doc(db, 'users', A, 'blocks', A), { blockedAt: serverTimestamp() }));
  });
});
