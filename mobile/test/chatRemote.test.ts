const mockBatch = { set: jest.fn(), commit: jest.fn() };
const mockGetDoc = jest.fn();
const mockOnSnapshot = jest.fn();

jest.mock('../src/firebase/app', () => ({ getFirebase: () => ({ db: 'db' }) }));
jest.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDoc: (ref: unknown) => mockGetDoc(ref),
  serverTimestamp: () => 'TS',
  writeBatch: () => mockBatch,
  collection: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  limit: (n: number) => ({ limit: n }),
  orderBy: (field: string, dir: string) => ({ orderBy: [field, dir] }),
  query: (ref: unknown, ...parts: unknown[]) => ({ ref, parts }),
  onSnapshot: (...args: unknown[]) => mockOnSnapshot(...args),
}));

import { firestoreChatRemote, messagesFromDocs, summariesFromDocs } from '../src/social/chatRemote';

const ts = (ms: number) => ({ toMillis: () => ms });

describe('messagesFromDocs', () => {
  it('converts timestamps and nulls the game on text', () => {
    const out = messagesFromDocs([{ id: 'a_1', data: { from: 'a', kind: 'text', text: 'hi', game: null, createdAt: ts(5000) } }]);
    expect(out).toEqual([{ id: 'a_1', from: 'a', kind: 'text', text: 'hi', game: null, createdAt: 5000 }]);
  });
  it('keeps the game of a game message', () => {
    const game = { appid: 1, name: 'G', image: 'https://x/y.jpg' };
    const out = messagesFromDocs([{ id: 'a_2', data: { from: 'a', kind: 'game', text: '', game, createdAt: ts(7) } }]);
    expect(out[0]).toMatchObject({ kind: 'game', game, createdAt: 7 });
  });
  it('drops malformed documents', () => {
    const ok = { from: 'a', kind: 'text', text: 'hi', game: null, createdAt: ts(1) };
    const out = messagesFromDocs([
      { id: 'x1', data: null },
      { id: 'x2', data: { ...ok, createdAt: null } },
      { id: 'x3', data: { ...ok, kind: 'other' } },
      { id: 'x4', data: { ...ok, kind: 'game', game: null } },
      { id: 'ok', data: ok },
    ]);
    expect(out.map((m) => m.id)).toEqual(['ok']);
  });
});

describe('summariesFromDocs', () => {
  const base = {
    members: ['a', 'b'], seq: { a: 3 }, lastMid: 'b_1', lastText: 'hola', lastKind: 'text', lastFrom: 'b',
    lastAt: ts(900), readAt: { a: ts(400), b: ts(900) },
  };
  it('takes my readAt and seq', () => {
    expect(summariesFromDocs([{ id: 'a_b', data: base }], 'a')).toEqual([
      { id: 'a_b', other: 'b', lastText: 'hola', lastKind: 'text', lastFrom: 'b', lastAt: 900, readAt: 400, seq: 3 },
    ]);
  });
  it('defaults readAt and seq to 0', () => {
    const out = summariesFromDocs([{ id: 'a_b', data: { ...base, seq: {}, readAt: undefined } }], 'a');
    expect(out[0]).toMatchObject({ readAt: 0, seq: 0 });
  });
  it('uses the other side when I am the larger uid', () => {
    expect(summariesFromDocs([{ id: 'a_b', data: base }], 'b')[0]).toMatchObject({ other: 'a', seq: 0, readAt: 900 });
  });
  it('drops malformed documents', () => {
    expect(summariesFromDocs([{ id: 'a_b', data: { ...base, lastAt: null } }], 'a')).toEqual([]);
  });
});

describe('send', () => {
  const remote = firestoreChatRemote();
  const denied = Object.assign(new Error('denied'), { code: 'permission-denied' });
  const exists = (data?: unknown) => ({ exists: () => data !== undefined, data: () => data });
  const chatWrite = () => mockBatch.set.mock.calls[mockBatch.set.mock.calls.length - 1];

  beforeEach(() => {
    mockBatch.set.mockReset();
    mockBatch.commit.mockReset().mockResolvedValue(undefined);
    mockGetDoc.mockReset();
  });

  it('first send writes message and chat with members and createdAt', async () => {
    mockGetDoc.mockResolvedValueOnce(exists());
    await expect(remote.send('a_b', 'b', 1, { kind: 'text', text: '  hola ' })).resolves.toBe('sent');
    expect(mockBatch.set).toHaveBeenNthCalledWith(1, { path: 'chats/a_b/messages/b_1' }, { from: 'b', kind: 'text', text: 'hola', game: null, createdAt: 'TS' });
    expect(chatWrite()).toEqual([
      { path: 'chats/a_b' },
      {
        seq: { b: 1 }, lastMid: 'b_1', lastText: 'hola', lastKind: 'text', lastFrom: 'b', lastAt: 'TS',
        sentAt: { b: 'TS' }, members: ['a', 'b'], createdAt: 'TS',
      },
      { merge: true },
    ]);
  });

  it('sends into an existing chat without members or createdAt, game preview is its name', async () => {
    mockGetDoc.mockResolvedValueOnce(exists({ seq: { b: 1 } }));
    const game = { appid: 9, name: 'Game', image: 'https://x/i.jpg' };
    await remote.send('a_b', 'b', 1, { kind: 'game', game });
    expect(mockBatch.set.mock.calls[0][1]).toEqual({ from: 'b', kind: 'game', text: '', game, createdAt: 'TS' });
    const data = chatWrite()[1];
    expect(data.lastText).toBe('Game');
    expect(data).not.toHaveProperty('members');
    expect(data).not.toHaveProperty('createdAt');
    expect(data).not.toHaveProperty('readAt');
  });

  it('returns duplicate when the message already exists with the same content', async () => {
    mockGetDoc
      .mockResolvedValueOnce(exists({ seq: { a: 1 } }))
      .mockResolvedValueOnce(exists({ from: 'a', kind: 'text', text: 'hi', game: null }));
    mockBatch.commit.mockRejectedValueOnce(denied);
    await expect(remote.send('a_b', 'a', 2, { kind: 'text', text: 'hi' })).resolves.toBe('duplicate');
  });

  it('throws when the existing message differs', async () => {
    mockGetDoc
      .mockResolvedValueOnce(exists({ seq: { a: 1 } }))
      .mockResolvedValueOnce(exists({ from: 'a', kind: 'text', text: 'other', game: null }));
    mockBatch.commit.mockRejectedValueOnce(denied);
    await expect(remote.send('a_b', 'a', 2, { kind: 'text', text: 'hi' })).rejects.toBe(denied);
  });

  it('retries once without members when the chat was created meanwhile', async () => {
    mockGetDoc
      .mockResolvedValueOnce(exists())
      .mockResolvedValueOnce(exists())
      .mockResolvedValueOnce(exists({ seq: { b: 1 } }));
    mockBatch.commit.mockRejectedValueOnce(denied);
    await expect(remote.send('a_b', 'a', 1, { kind: 'text', text: 'hi' })).resolves.toBe('sent');
    expect(mockBatch.commit).toHaveBeenCalledTimes(2);
    expect(chatWrite()[1]).not.toHaveProperty('members');
    expect(mockBatch.set.mock.calls[2][0]).toEqual({ path: 'chats/a_b/messages/a_1' });
  });

  it('throws a denial that is neither duplicate nor create race (e.g. blocked)', async () => {
    mockGetDoc.mockResolvedValueOnce(exists({ seq: {} })).mockResolvedValueOnce(exists());
    mockBatch.commit.mockRejectedValueOnce(denied);
    await expect(remote.send('a_b', 'a', 1, { kind: 'text', text: 'hi' })).rejects.toBe(denied);
    expect(mockBatch.commit).toHaveBeenCalledTimes(1);
  });

  it('does not inspect non-permission errors', async () => {
    const net = new Error('offline');
    mockGetDoc.mockResolvedValueOnce(exists());
    mockBatch.commit.mockRejectedValueOnce(net);
    await expect(remote.send('a_b', 'a', 1, { kind: 'text', text: 'hi' })).rejects.toBe(net);
    expect(mockGetDoc).toHaveBeenCalledTimes(1);
  });
});

describe('watchMessages', () => {
  const remote = firestoreChatRemote();
  const snapDoc = (id: string, createdAt: number, pending = false) => ({
    id,
    metadata: { hasPendingWrites: pending },
    data: () => ({ from: id.split('_')[0], kind: 'text', text: id, game: null, createdAt: ts(createdAt) }),
  });

  it('leaves out messages the server has not confirmed yet (a refused batch would take them back)', () => {
    mockOnSnapshot.mockReset().mockReturnValue(() => {});
    const cb = jest.fn();
    remote.watchMessages('a_b', 'a', cb, () => {});
    const onNext = mockOnSnapshot.mock.calls[0].find((a: unknown) => typeof a === 'function') as (snap: unknown) => void;
    onNext({ docs: [snapDoc('a_2', 30, true), snapDoc('b_1', 20)] });
    expect(cb).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'b_1' })]);
    onNext({ docs: [snapDoc('a_2', 31), snapDoc('b_1', 20)] });
    expect(cb.mock.calls[1][0].map((m: { id: string }) => m.id)).toEqual(['b_1', 'a_2']);
  });
});
