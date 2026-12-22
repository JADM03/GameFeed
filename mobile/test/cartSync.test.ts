import { cartFromDocs } from '../src/cart/cartRemote';
import { syncCart } from '../src/cart/cartSync';
import { createKnownStore } from '../src/sync/known';
import { fakeCartRemote, item, memoryStore } from './helpers';

afterEach(() => jest.useRealTimers());

test('syncCart pulls, merges and pushes only what changed', async () => {
  const remote = fakeCartRemote({ u1: { '3': item(3, { updatedAt: 7 }) } });
  const merged = await syncCart('u1', { '1': item(1, { updatedAt: 10 }) }, { remote });
  expect(Object.keys(merged).sort()).toEqual(['1', '3']);
  expect(remote.pushed).toEqual([[1]]);
});

test('syncCart does not push when nothing changed locally', async () => {
  const remote = fakeCartRemote({ u1: { '3': item(3, { updatedAt: 7 }) } });
  await syncCart('u1', {}, { remote });
  expect(remote.pushed).toEqual([]);
});

test('syncCart times out when the network hangs', async () => {
  jest.useFakeTimers();
  const p = syncCart('u1', {}, { remote: fakeCartRemote({}, { hang: true }), timeoutMs: 15000 });
  const failed = expect(p).rejects.toThrow('timed out');
  await jest.advanceTimersByTimeAsync(15000);
  await failed;
});

test('syncCart fails when the remote fails and clears its timer', async () => {
  jest.useFakeTimers();
  await expect(syncCart('u1', {}, { remote: fakeCartRemote({}, { fail: true }) })).rejects.toThrow();
  expect(jest.getTimerCount()).toBe(0);
});

test('syncCart stops before pushing when the session is no longer current', async () => {
  const remote = fakeCartRemote();
  await expect(syncCart('u1', { '1': item(1, { updatedAt: 1 }) }, { remote, isCurrent: () => false })).rejects.toThrow();
  expect(remote.pushed).toEqual([]);
});

test('cartFromDocs keeps valid documents and drops invalid ones', () => {
  const good = item(4, { updatedAt: 3, priceAtAdd: { final: 999, currency: 'EUR', formatted: '9,99€' } });
  const cart = cartFromDocs([
    { id: '4', data: good },
    { id: '5', data: item(6) },                                         // appid does not match the id
    { id: '7', data: { ...item(7), priceAtAdd: {} } },                  // malformed price
    { id: '8', data: { ...item(8), updatedAt: 'x' } },
    { id: '9', data: null },
  ]);
  expect(cart).toEqual({ '4': good });
});

describe('asking before reading', () => {
  const cartOf = (...items: ReturnType<typeof item>[]) => Object.fromEntries(items.map((i) => [String(i.appid), i]));
  /** A device that has already synced once with an account holding games 1 and 2. */
  async function synced() {
    const remote = fakeCartRemote({ u1: cartOf(item(1, { updatedAt: 10 }), item(2, { updatedAt: 20 })) });
    const known = createKnownStore(memoryStore(), 'k');
    const local = await syncCart('u1', {}, { remote, known });
    expect(remote.pulls).toEqual(['u1']);
    remote.pulls.length = 0;
    return { remote, known, local };
  }

  test('the first sync reads everything; with nothing new the next ones read nothing', async () => {
    const { remote, known, local } = await synced();
    expect(await syncCart('u1', local, { remote, known })).toEqual(local);
    expect(remote.pulls).toEqual([]);
    expect(remote.pushed).toEqual([]);
  });

  test('changes made here are only uploaded, and the next sync knows about them', async () => {
    const { remote, known, local } = await synced();
    const next = { ...local, '1': item(1, { updatedAt: 30, deleted: true }), '3': item(3, { updatedAt: 31 }) };
    expect(await syncCart('u1', next, { remote, known })).toEqual(next);
    expect(remote.pushed).toEqual([[1, 3]]);
    await syncCart('u1', next, { remote, known });
    expect(remote.pulls).toEqual([]);
    expect(remote.pushed).toHaveLength(1);
  });

  test('changes made on another device are read, and the newest of each game wins', async () => {
    const { remote, known, local } = await synced();
    remote.data.u1 = { ...remote.data.u1, '1': item(1, { updatedAt: 50, name: 'theirs' }), '4': item(4, { updatedAt: 40 }) };
    const mine = { ...local, '1': item(1, { updatedAt: 45, name: 'mine, older' }), '2': item(2, { updatedAt: 60, name: 'mine, newer' }) };
    const merged = await syncCart('u1', mine, { remote, known });
    expect(remote.pulls).toEqual(['u1']);
    expect([merged['1'].name, merged['2'].name, Object.keys(merged).length]).toEqual(['theirs', 'mine, newer', 3]);
    expect(remote.pushed).toEqual([[2]]);
    await syncCart('u1', merged, { remote, known });
    expect(remote.pulls).toEqual(['u1']);
  });

  test('when the question fails everything is read', async () => {
    const { remote, known, local } = await synced();
    remote.failCheck = true;
    await syncCart('u1', { ...local, '3': item(3, { updatedAt: 31 }) }, { remote, known });
    expect(remote.pulls).toEqual(['u1']);
    expect(remote.pushed).toEqual([[3]]);
  });

  test('a question without an answer gives way to a full read after 5 seconds', async () => {
    const { remote, known, local } = await synced();
    jest.useFakeTimers();
    remote.check = () => new Promise(() => {});
    const done = syncCart('u1', local, { remote, known });
    await jest.advanceTimersByTimeAsync(4_999);
    expect(remote.pulls).toEqual([]);
    await jest.advanceTimersByTimeAsync(1);
    await done;
    expect(remote.pulls).toEqual(['u1']);
  });

  test('an upload that fails is repeated the next time', async () => {
    const { remote, known, local } = await synced();
    const push = remote.push;
    remote.push = () => Promise.reject(new Error('offline'));
    const next = { ...local, '3': item(3, { updatedAt: 31 }) };
    await expect(syncCart('u1', next, { remote, known })).rejects.toThrow('offline');
    remote.push = push;
    await syncCart('u1', next, { remote, known });
    expect(Object.keys(remote.data.u1)).toEqual(['1', '2', '3']);
  });

  test('a device missing games the server has, or holding older ones, reads everything', async () => {
    const lost = await synced();
    expect(Object.keys(await syncCart('u1', cartOf(item(1, { updatedAt: 10 })), { remote: lost.remote, known: lost.known }))).toEqual(['1', '2']);
    expect(lost.remote.pulls).toEqual(['u1']);
    const older = await synced();
    const merged = await syncCart('u1', { ...older.local, '2': item(2, { updatedAt: 5 }) }, { remote: older.remote, known: older.known });
    expect(merged['2'].updatedAt).toBe(20);
    expect(older.remote.pushed).toEqual([]);
  });

  test('another account is read in full', async () => {
    const { remote, known, local } = await synced();
    await syncCart('u2', local, { remote, known });
    expect(remote.pulls).toEqual(['u2']);
    expect(remote.pushed).toEqual([[1, 2]]);
  });

  test('a document the app cannot read does not cause a full read every time', async () => {
    const { remote, known, local } = await synced();
    const { pull, check } = remote;
    const extra = { count: 1, sum: 99 };
    remote.pull = async (uid) => ({ ...(await pull(uid)), skipped: extra });
    remote.check = async (uid) => { const f = await check(uid); return { count: f.count + extra.count, sum: f.sum + extra.sum }; };
    await syncCart('u1', local, { remote, known });
    await syncCart('u1', local, { remote, known });
    expect(remote.pulls).toEqual(['u1']);
  });

  test('a session that changes while asking stops there', async () => {
    const { remote, known, local } = await synced();
    await expect(syncCart('u1', { ...local, '3': item(3, { updatedAt: 31 }) }, { remote, known, isCurrent: () => false })).rejects.toThrow();
    expect([remote.pulls, remote.pushed]).toEqual([[], []]);
  });
});
