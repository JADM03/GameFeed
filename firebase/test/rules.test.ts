import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  count,
  deleteDoc,
  doc,
  getDoc,
  getAggregateFromServer,
  getDocs,
  increment,
  limit,
  query,
  setDoc,
  sum,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const A = 'userA';
const B = 'userB';
const ANON = 'anonUser';
const APPID = '730';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-gamefeed',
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

function reserve(db: Firestore, uid: string, name: string, createdAt = 1000) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'usernames', name), { uid });
  batch.set(doc(db, 'profiles', uid), { username: name, createdAt });
  return batch.commit();
}

function likeBatch(db: Firestore, uid: string, appid: string, counter: Record<string, unknown> = { count: increment(1) }) {
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid, 'likes', appid), { appid: Number(appid), likedAt: 2000 });
  batch.set(doc(db, 'likeCounts', appid), counter, { merge: true });
  return batch.commit();
}

function unlikeBatch(db: Firestore, uid: string, appid: string, counter: Record<string, unknown> = { count: increment(-1) }) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'users', uid, 'likes', appid));
  batch.set(doc(db, 'likeCounts', appid), counter, { merge: true });
  return batch.commit();
}

describe('public reads and anonymous writes', () => {
  it('everyone, also unauthenticated, can read usernames, profiles and likeCounts', async () => {
    await seed({
      'usernames/juan': { uid: A },
      [`profiles/${A}`]: { username: 'juan', createdAt: 1000 },
      [`likeCounts/${APPID}`]: { count: 3 },
    });
    for (const db of [unauthenticated(), anonymous(), registered(B)]) {
      await assertSucceeds(getDoc(doc(db, 'usernames', 'juan')));
      await assertSucceeds(getDoc(doc(db, 'profiles', A)));
      await assertSucceeds(getDoc(doc(db, 'likeCounts', APPID)));
    }
  });

  it('anonymous cannot reserve a username', async () => {
    const db = anonymous();
    await assertFails(reserve(db, ANON, 'x_anon'));
    await assertFails(setDoc(doc(db, 'usernames', 'x'), { uid: ANON }));
  });

  it('anonymous cannot like', async () => {
    await assertFails(likeBatch(anonymous(), ANON, APPID));
  });
});

describe('unverified accounts', () => {
  it('unverified account cannot claim a username', async () => {
    await assertFails(reserve(unverified(A), A, 'juan'));
  });

  it('unverified account cannot write its profile', async () => {
    await seed({
      'usernames/juan': { uid: A },
      [`profiles/${A}`]: { username: 'juan', createdAt: 1000 },
    });
    const db = unverified(A);
    const batch = writeBatch(db);
    batch.set(doc(db, 'usernames', 'nuevo'), { uid: A });
    batch.delete(doc(db, 'usernames', 'juan'));
    batch.set(doc(db, 'profiles', A), { username: 'nuevo', createdAt: 1000 });
    await assertFails(batch.commit());
  });

  it('unverified account cannot like a game', async () => {
    await assertFails(likeBatch(unverified(A), A, APPID));
  });

  it('unverified account can still write its cart and saved', async () => {
    const db = unverified(A);
    await assertSucceeds(
      setDoc(doc(db, 'users', A, 'cart', APPID), {
        appid: 730, name: 'CS', headerImage: 'https://x/y.jpg', addedAt: 1, updatedAt: 1, deleted: false,
      }),
    );
    await assertSucceeds(
      setDoc(doc(db, 'users', A, 'saved', APPID), {
        appid: 730, name: 'CS', headerImage: 'https://x/y.jpg', savedAt: 1, folders: [], updatedAt: 1, deleted: false,
      }),
    );
  });
});

describe('usernames and profiles', () => {
  it('A reserves juan with the profile in one batch', async () => {
    await assertSucceeds(reserve(registered(A), A, 'juan'));
  });

  it('B cannot reserve a name A already holds', async () => {
    await reserve(registered(A), A, 'juan');
    await assertFails(reserve(registered(B), B, 'juan'));
  });

  it('A cannot reserve without writing the profile', async () => {
    await assertFails(setDoc(doc(registered(A), 'usernames', 'juan'), { uid: A }));
  });

  it('A cannot reserve a second name while keeping juan', async () => {
    const db = registered(A);
    await reserve(db, A, 'juan');
    await assertFails(setDoc(doc(db, 'usernames', 'otro'), { uid: A }));
    await assertFails(reserve(db, A, 'otro', 1000));
  });

  it('rejects names with capitals, too short or with spaces', async () => {
    const db = registered(A);
    await assertFails(reserve(db, A, 'Juan'));
    await assertFails(reserve(db, A, 'ju'));
    await assertFails(reserve(db, A, 'juan perez'));
    await assertFails(reserve(db, A, 'a'.repeat(21)));
  });

  it('rejects a reservation for another uid', async () => {
    const db = registered(A);
    const batch = writeBatch(db);
    batch.set(doc(db, 'usernames', 'juan'), { uid: B });
    batch.set(doc(db, 'profiles', A), { username: 'juan', createdAt: 1000 });
    await assertFails(batch.commit());
  });

  it('rejects a profile with extra fields or a non-number createdAt', async () => {
    const db = registered(A);
    let batch = writeBatch(db);
    batch.set(doc(db, 'usernames', 'juan'), { uid: A });
    batch.set(doc(db, 'profiles', A), { username: 'juan', createdAt: 1000, admin: true });
    await assertFails(batch.commit());
    batch = writeBatch(db);
    batch.set(doc(db, 'usernames', 'juan'), { uid: A });
    batch.set(doc(db, 'profiles', A), { username: 'juan', createdAt: '1000' });
    await assertFails(batch.commit());
  });

  it('rename: create the new name, delete the old one and update the profile in one batch', async () => {
    const db = registered(A);
    await reserve(db, A, 'juan', 1000);
    const batch = writeBatch(db);
    batch.set(doc(db, 'usernames', 'nuevo'), { uid: A });
    batch.delete(doc(db, 'usernames', 'juan'));
    batch.set(doc(db, 'profiles', A), { username: 'nuevo', createdAt: 1000 });
    await assertSucceeds(batch.commit());
  });

  it('rename cannot change createdAt', async () => {
    const db = registered(A);
    await reserve(db, A, 'juan', 1000);
    const batch = writeBatch(db);
    batch.set(doc(db, 'usernames', 'nuevo'), { uid: A });
    batch.delete(doc(db, 'usernames', 'juan'));
    batch.set(doc(db, 'profiles', A), { username: 'nuevo', createdAt: 5 });
    await assertFails(batch.commit());
  });

  it('deleting juan alone is denied', async () => {
    const db = registered(A);
    await reserve(db, A, 'juan');
    await assertFails(deleteDoc(doc(db, 'usernames', 'juan')));
  });

  it('B cannot delete A\'s name nor write A\'s profile', async () => {
    await reserve(registered(A), A, 'juan');
    const db = registered(B);
    await assertFails(deleteDoc(doc(db, 'usernames', 'juan')));
    await assertFails(setDoc(doc(db, 'profiles', A), { username: 'juan', createdAt: 1 }));
  });

  it('the profile cannot be deleted', async () => {
    const db = registered(A);
    await reserve(db, A, 'juan');
    await assertFails(deleteDoc(doc(db, 'profiles', A)));
  });
});

describe('likes and counters', () => {
  it('like with a missing counter creates count 1', async () => {
    await assertSucceeds(likeBatch(registered(A), A, APPID));
  });

  it('like with an existing counter adds 1', async () => {
    await seed({ [`likeCounts/${APPID}`]: { count: 4 } });
    await assertSucceeds(likeBatch(registered(A), A, APPID));
  });

  it('like with count 2 on a missing counter is denied', async () => {
    await assertFails(likeBatch(registered(A), A, APPID, { count: 2 }));
  });

  it('like adding 2 to an existing counter is denied', async () => {
    await seed({ [`likeCounts/${APPID}`]: { count: 4 } });
    await assertFails(likeBatch(registered(A), A, APPID, { count: increment(2) }));
  });

  it('counter +1 without a like is denied', async () => {
    const db = registered(A);
    await assertFails(setDoc(doc(db, 'likeCounts', APPID), { count: increment(1) }, { merge: true }));
    await seed({ [`likeCounts/${APPID}`]: { count: 4 } });
    await assertFails(setDoc(doc(db, 'likeCounts', APPID), { count: increment(1) }, { merge: true }));
  });

  it('counter +1 by someone who already liked the game is denied', async () => {
    const db = registered(A);
    await likeBatch(db, A, APPID);
    await assertFails(setDoc(doc(db, 'likeCounts', APPID), { count: increment(1) }, { merge: true }));
  });

  it('like without the counter is denied', async () => {
    const db = registered(A);
    await assertFails(setDoc(doc(db, 'users', A, 'likes', APPID), { appid: 730, likedAt: 2000 }));
  });

  it('a second like by A on the same game is denied', async () => {
    const db = registered(A);
    await likeBatch(db, A, APPID);
    await assertFails(likeBatch(db, A, APPID));
  });

  it('two people liking the same game both count', async () => {
    await assertSucceeds(likeBatch(registered(A), A, APPID));
    await assertSucceeds(likeBatch(registered(B), B, APPID));
  });

  it('unlike with -1 is allowed', async () => {
    const db = registered(A);
    await likeBatch(db, A, APPID);
    await assertSucceeds(unlikeBatch(db, A, APPID));
  });

  it('unlike leaving the count unchanged is denied', async () => {
    const db = registered(A);
    await likeBatch(db, A, APPID);
    await assertFails(unlikeBatch(db, A, APPID, { count: increment(0) }));
    await assertFails(deleteDoc(doc(db, 'users', A, 'likes', APPID)));
  });

  it('counter -1 without removing a like is denied', async () => {
    const db = registered(A);
    await likeBatch(db, A, APPID);
    await seed({ [`likeCounts/${APPID}`]: { count: 5 } });
    await assertFails(setDoc(doc(db, 'likeCounts', APPID), { count: increment(-1) }, { merge: true }));
  });

  it('count below 0 is denied', async () => {
    await seed({
      [`users/${A}/likes/${APPID}`]: { appid: 730, likedAt: 2000 },
      [`likeCounts/${APPID}`]: { count: 0 },
    });
    await assertFails(unlikeBatch(registered(A), A, APPID));
  });

  it('a non-integer counter (1.5) is denied', async () => {
    await assertFails(likeBatch(registered(A), A, APPID, { count: 1.5 }));
  });

  it('a first counter written as the double 1.0 is denied', async () => {
    // The JS SDK sends whole numbers as integers, so commit through the
    // emulator REST API with an explicit doubleValue and an unsigned mock token.
    const encode = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const token = [
      encode({ alg: 'none', typ: 'JWT' }),
      encode({
        iss: 'https://securetoken.google.com/demo-gamefeed',
        aud: 'demo-gamefeed',
        sub: A,
        user_id: A,
        email_verified: true,
        iat: now,
        exp: now + 3600,
        auth_time: now,
        firebase: { sign_in_provider: 'password', identities: {} },
      }),
      '',
    ].join('.');
    const root = 'projects/demo-gamefeed/databases/(default)/documents';
    const commit = (count: Record<string, unknown>) =>
      fetch(`http://127.0.0.1:8080/v1/${root}:commit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: `${root}/users/${A}/likes/${APPID}`,
                fields: { appid: { integerValue: APPID }, likedAt: { integerValue: '2000' } },
              },
            },
            { update: { name: `${root}/likeCounts/${APPID}`, fields: { count } } },
          ],
        }),
      });
    const asDouble = await commit({ doubleValue: 1.0 });
    expect(asDouble.status).toBe(403);
    // Control: the same request with an integer passes, so the token and shape are right.
    const asInt = await commit({ integerValue: '1' });
    expect(asInt.status).toBe(200);
  });

  it('extra fields on the counter are denied', async () => {
    await assertFails(likeBatch(registered(A), A, APPID, { count: increment(1), hacked: true }));
  });

  it('the counter cannot be deleted', async () => {
    await seed({ [`likeCounts/${APPID}`]: { count: 4 } });
    await assertFails(deleteDoc(doc(registered(A), 'likeCounts', APPID)));
  });

  it('appid abc is denied', async () => {
    const db = registered(A);
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', A, 'likes', 'abc'), { appid: 0, likedAt: 2000 });
    batch.set(doc(db, 'likeCounts', 'abc'), { count: increment(1) }, { merge: true });
    await assertFails(batch.commit());
  });

  it('like with a mismatched appid field is denied', async () => {
    const db = registered(A);
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', A, 'likes', APPID), { appid: 440, likedAt: 2000 });
    batch.set(doc(db, 'likeCounts', APPID), { count: increment(1) }, { merge: true });
    await assertFails(batch.commit());
  });

  it('A reads own likes, B cannot read A\'s likes', async () => {
    await likeBatch(registered(A), A, APPID);
    await assertSucceeds(getDoc(doc(registered(A), 'users', A, 'likes', APPID)));
    await assertFails(getDoc(doc(registered(B), 'users', A, 'likes', APPID)));
  });

  it('B cannot like on A\'s behalf', async () => {
    await assertFails(likeBatch(registered(B), A, APPID));
  });
});

describe('existing rules smoke test', () => {
  it('owner writes settings, cart, saved and folders; others cannot read them', async () => {
    const db = registered(A);
    await assertSucceeds(setDoc(doc(db, 'users', A), { region: 'es', language: 'es', updatedAt: 1 }));
    await assertSucceeds(
      setDoc(doc(db, 'users', A, 'cart', APPID), {
        appid: 730, name: 'CS', headerImage: 'https://x/y.jpg', addedAt: 1, updatedAt: 1, deleted: false,
      }),
    );
    await assertSucceeds(
      setDoc(doc(db, 'users', A, 'saved', APPID), {
        appid: 730, name: 'CS', headerImage: 'https://x/y.jpg', savedAt: 1, folders: [], updatedAt: 1, deleted: false,
      }),
    );
    await assertSucceeds(
      setDoc(doc(db, 'users', A, 'folders', 'f1'), {
        id: 'f1', name: 'Mine', system: false, createdAt: 1, updatedAt: 1, deleted: false,
      }),
    );
    const anon = anonymous();
    await assertSucceeds(setDoc(doc(anon, 'users', ANON), { language: 'en', updatedAt: 1 }));
    const other = registered(B);
    await assertFails(getDoc(doc(other, 'users', A)));
    await assertFails(getDoc(doc(other, 'users', A, 'cart', APPID)));
    await assertFails(setDoc(doc(other, 'users', A), { language: 'en' }));
  });
});

describe('public listings', () => {
  it('nobody can list usernames or profiles', async () => {
    await seed({ 'usernames/juan': { uid: A }, [`profiles/${A}`]: { username: 'juan', createdAt: 1000 } });
    for (const db of [unauthenticated(), anonymous(), registered(B)]) {
      for (const name of ['usernames', 'profiles']) {
        await assertFails(getDocs(collection(db, name)));
        await assertFails(getDocs(query(collection(db, name), limit(1))));
      }
    }
  });

  it('the ingest can still list likeCounts and commentCounts in pages of 300', async () => {
    await seed({ 'likeCounts/10': { count: 1 }, 'commentCounts/10': { count: 1 } });
    for (const name of ['likeCounts', 'commentCounts']) {
      await assertSucceeds(getDocs(query(collection(unauthenticated(), name), limit(300))));
    }
  });
});

describe('asking whether anything changed (count and sum)', () => {
  const ask = (db: Firestore, name: string, field: string) =>
    getAggregateFromServer(collection(db, 'users', A, name), { count: count(), sum: sum(field) });

  it.each([['cart', 'updatedAt'], ['saved', 'updatedAt'], ['folders', 'updatedAt'], ['likes', 'likedAt']])(
    'the owner can ask it of %s and nobody else can', async (name, field) => {
      const at = 1797900000000;
      await seed({ [`users/${A}/${name}/1`]: { [field]: at }, [`users/${A}/${name}/2`]: { [field]: at + 1 } });
      expect((await ask(registered(A), name, field)).data()).toEqual({ count: 2, sum: 2 * at + 1 });
      await assertFails(ask(registered(B), name, field));
      await assertFails(ask(unauthenticated(), name, field));
    });
});
