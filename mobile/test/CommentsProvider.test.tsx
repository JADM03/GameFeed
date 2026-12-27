import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { ProfileProvider, useProfile } from '../src/feed/ProfileProvider';
import { commentLikeKey, type CommentItem } from '../src/social/comments';
import { CommentsProvider, useCommentThread, useComments, type CommentTarget } from '../src/social/CommentsProvider';
import type { CommentsRemote } from '../src/social/commentsRemote';
import { memoryStore } from './helpers';

const mockPush = jest.fn();
const mockShow = jest.fn();
const mockRequire = jest.fn<Promise<string | null>, []>();
let mockSession: { uid: string; anonymous: boolean; verified: boolean } | null;
let mockIdentity: { status: 'none' | 'loading' | 'ready'; username: string | null };

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../src/components/Toast', () => ({ useToast: () => ({ show: mockShow }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useReadySession: () => mockSession, useAccountDeleted: () => {} }));
jest.mock('../src/social/IdentityProvider', () => ({ useIdentity: () => ({ ...mockIdentity, requireUsername: mockRequire }) }));
jest.mock('../src/settings/SettingsProvider', () => ({
  useCopy: () => jest.requireActual('../src/i18n/strings').en,
}));

const NOW = Date.parse('2026-12-15T12:00:00Z');
let clockNow = NOW;

const item = (id: string, over: Partial<CommentItem> = {}): CommentItem => ({
  id, parent: null, uid: 'other', username: 'ana', text: `text ${id}`, createdAt: NOW - 1000, likes: 0, replies: 0, deleted: false, ...over,
});
const reply = (id: string, parent: string, over: Partial<CommentItem> = {}) => item(id, { parent, ...over });

interface Game { count: number; comments: CommentItem[]; replies: Record<string, CommentItem[]> }
interface Held { method: string; label: string; resolve(): void; reject(e: Error): void }
interface FakeRemote extends CommentsRemote {
  calls: string[];
  held: Held[];
  hold: Set<string>;
  fail: Set<string>;
  games: Record<number, Game>;
  liked: Record<string, Set<string>>;
  page: number;
  release(method: string): Promise<void>;
  refuse(method: string): Promise<void>;
}

function fakeRemote(games: Record<number, Game> = {}, liked: Record<string, Set<string>> = {}): FakeRemote {
  let seq = 0;
  const run = <T,>(method: string, label: string, value: () => T): Promise<T> => {
    r.calls.push(label);
    if (r.fail.has(method)) { r.fail.delete(method); return Promise.reject(new Error('denied')); }
    if (!r.hold.has(method)) return Promise.resolve().then(value);
    return new Promise<T>((resolve, reject) => { r.held.push({ method, label, resolve: () => resolve(value()), reject }); });
  };
  const game = (appid: number) => (r.games[appid] ??= { count: 0, comments: [], replies: {} });
  const slice = (list: CommentItem[], cursor: unknown) => {
    const from = typeof cursor === 'number' ? cursor : 0;
    const to = from + r.page;
    return { items: list.slice(from, to), cursor: to < list.length ? to : null };
  };
  const take = async (method: string, ok: boolean) => {
    const i = r.held.findIndex((h) => h.method === method);
    if (i < 0) throw new Error(`nothing held for ${method}`);
    const [h] = r.held.splice(i, 1);
    await act(async () => { if (ok) h.resolve(); else h.reject(new Error('denied')); });
    await settle();
  };
  const r: FakeRemote = {
    calls: [], held: [], hold: new Set(), fail: new Set(), games, liked, page: 2,
    count: (appid) => run('count', `count:${appid}`, () => game(appid).count),
    comments: (appid, cursor) => run('comments', `comments:${appid}:${String(cursor ?? '')}`, () => slice(game(appid).comments, cursor)),
    replies: (appid, cid, cursor) => run('replies', `replies:${appid}:${cid}:${String(cursor ?? '')}`, () => slice(game(appid).replies[cid] ?? [], cursor)),
    post: (uid, username, appid, text, parent) => run('post', `post:${appid}:${parent ?? ''}:${text}`, () => {
      seq += 1;
      return { id: `${uid}_${seq}`, parent, uid, username, text: text.trim(), createdAt: NOW, likes: 0, replies: 0, deleted: false };
    }),
    remove: (_uid, appid, id, parent) => run('remove', `remove:${appid}:${parent ?? ''}:${id}`, () => undefined),
    like: (uid, appid, id, parent) => run('like', `like:${commentLikeKey(appid, id, parent)}`, () => { (r.liked[uid] ??= new Set()).add(commentLikeKey(appid, id, parent)); }),
    unlike: (uid, appid, id, parent) => run('unlike', `unlike:${commentLikeKey(appid, id, parent)}`, () => { r.liked[uid]?.delete(commentLikeKey(appid, id, parent)); }),
    likedAmong: (uid, appid, items) => run('likedAmong', `likedAmong:${appid}:${items.map((i) => i.id).join(',')}`, () =>
      new Set(items.map((i) => commentLikeKey(appid, i.id, i.parent)).filter((k) => r.liked[uid]?.has(k)))),
    release: (method) => take(method, true),
    refuse: (method) => take(method, false),
  };
  return r;
}

const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });

const RPG: CommentTarget = { appid: 5, name: 'Quest', genres: ['RPG'], comments: 7 };
const OTHER: CommentTarget = { appid: 6, name: 'Other', genres: ['Action'], comments: 2 };

// Every render, also those that renderHook's result replaces before the test can read them.
let renders: { appid: number | null; canWrite: boolean; items: string[]; liked: boolean }[] = [];

function use(target: CommentTarget | null) {
  const thread = useCommentThread(target);
  renders.push({ appid: target?.appid ?? null, canWrite: thread.canWrite, items: thread.items.map((c) => c.id), liked: thread.isLiked('c2', null) });
  return { thread, api: useComments(), profile: useProfile() };
}

async function mount(remote: FakeRemote, target: CommentTarget | null = RPG) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ProfileProvider store={memoryStore()}>
      <CommentsProvider remote={remote} now={() => clockNow}>{children}</CommentsProvider>
    </ProfileProvider>
  );
  const hook = await renderHook((p: { target: CommentTarget | null }) => use(p.target), { wrapper, initialProps: { target } });
  await settle();
  return hook;
}

const ids = (list: CommentItem[]) => list.map((c) => c.id);
const nonRead = (r: FakeRemote) => r.calls.filter((c) => !/^(count|comments|replies|likedAmong):/.test(c));

function base(): Record<number, Game> {
  return {
    5: {
      count: 7,
      comments: [item('c1', { likes: 3, replies: 2 }), item('c2', { likes: 1 }), item('c3')],
      replies: { c1: [reply('r1', 'c1'), reply('r2', 'c1')] },
    },
    6: { count: 2, comments: [item('d1'), item('d2')], replies: {} },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  clockNow = NOW;
  renders = [];
  mockSession = { uid: 'u1', anonymous: false, verified: true };
  mockIdentity = { status: 'ready', username: 'juan' };
  mockRequire.mockResolvedValue('juan');
});

describe('loading', () => {
  test('reads the count and the first page in parallel, then which of them you liked', async () => {
    const remote = fakeRemote(base(), { u1: new Set(['5_c2']) });
    remote.hold = new Set(['count', 'comments']);
    const { result } = await mount(remote);
    expect(result.current.thread.status).toBe('loading');
    expect(remote.calls).toEqual(['count:5', 'comments:5:']);
    remote.hold.clear();
    await remote.release('comments');
    expect(result.current.thread.status).toBe('loading');
    await remote.release('count');
    expect(remote.calls).toEqual(['count:5', 'comments:5:', 'likedAmong:5:c1,c2']);
    expect(result.current.thread.status).toBe('ready');
    expect(result.current.thread.count).toBe(7);
    expect(ids(result.current.thread.items)).toEqual(['c1', 'c2']);
    expect(result.current.thread.isLiked('c2', null)).toBe(true);
    expect(result.current.thread.isLiked('c1', null)).toBe(false);
    expect(result.current.thread.hasMore).toBe(true);
    expect(result.current.thread.canWrite).toBe(true);
  });

  test('an anonymous reader loads the thread but never asks which comments it liked', async () => {
    mockSession = { uid: 'a1', anonymous: true, verified: false };
    mockIdentity = { status: 'none', username: null };
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    expect(result.current.thread.status).toBe('ready');
    expect(remote.calls).toEqual(['count:5', 'comments:5:']);
    expect(result.current.thread.canWrite).toBe(false);
  });

  test('a failed load shows the error, and retry loads again', async () => {
    const remote = fakeRemote(base());
    remote.fail.add('comments');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = await mount(remote);
    expect(result.current.thread.status).toBe('error');
    // The error reaches the development console (a missing index brings the link that creates it).
    expect(warn).toHaveBeenCalledWith(expect.any(Error));
    warn.mockRestore();
    await act(async () => { result.current.thread.retry(); });
    await settle();
    expect(result.current.thread.status).toBe('ready');
    expect(ids(result.current.thread.items)).toEqual(['c1', 'c2']);
  });

  test('loadMore appends the next page until there is none', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.loadMore(); });
    await settle();
    expect(ids(result.current.thread.items)).toEqual(['c1', 'c2', 'c3']);
    expect(result.current.thread.hasMore).toBe(false);
    expect(remote.calls).toContain('likedAmong:5:c3');
  });

  test('replies load under their comment, can be hidden, and page in', async () => {
    const remote = fakeRemote(base());
    remote.games[5].replies.c1.push(reply('r3', 'c1'));
    const { result } = await mount(remote);
    expect(result.current.thread.repliesShown('c1')).toBe(false);
    expect(result.current.thread.hasMoreReplies('c1')).toBe(true);
    await act(async () => { result.current.thread.toggleReplies('c1'); });
    await settle();
    expect(result.current.thread.repliesShown('c1')).toBe(true);
    expect(ids(result.current.thread.repliesOf('c1'))).toEqual(['r1', 'r2']);
    expect(result.current.thread.hasMoreReplies('c1')).toBe(true);
    await act(async () => { result.current.thread.loadMoreReplies('c1'); });
    await settle();
    expect(ids(result.current.thread.repliesOf('c1'))).toEqual(['r1', 'r2', 'r3']);
    expect(result.current.thread.hasMoreReplies('c1')).toBe(false);
    await act(async () => { result.current.thread.toggleReplies('c1'); });
    expect(result.current.thread.repliesShown('c1')).toBe(false);
    await act(async () => { result.current.thread.toggleReplies('c1'); });
    await settle();
    expect(remote.calls.filter((c) => c.startsWith('replies:'))).toHaveLength(2);
  });
});

describe('changing the thread', () => {
  test('a late page of the previous game is discarded', async () => {
    const remote = fakeRemote(base());
    remote.hold = new Set(['count', 'comments']);
    const hook = await mount(remote);
    remote.hold.clear();
    await hook.rerender({ target: OTHER });
    await settle();
    expect(ids(hook.result.current.thread.items)).toEqual(['d1', 'd2']);
    remote.games[5].count = 99;
    await remote.release('count');
    await remote.release('comments');
    expect(ids(hook.result.current.thread.items)).toEqual(['d1', 'd2']);
    expect(hook.result.current.thread.count).toBe(2);
    expect(hook.result.current.api.countFor(RPG)).toBe(7);
  });

  test('closing the thread with a post in flight leaves nothing of it in the next one', async () => {
    const remote = fakeRemote(base());
    const hook = await mount(remote);
    remote.hold = new Set(['post']);
    await act(async () => { hook.result.current.thread.post('hello', null); });
    expect(hook.result.current.thread.posting).toBe(true);
    await hook.rerender({ target: null });
    await hook.rerender({ target: OTHER });
    await settle();
    expect(hook.result.current.thread.posting).toBe(false);
    await remote.release('post');
    expect(ids(hook.result.current.thread.items)).toEqual(['d1', 'd2']);
    expect(hook.result.current.thread.count).toBe(2);
  });

  test('a post that fails after the thread changed shows no toast in the new thread', async () => {
    const remote = fakeRemote(base());
    const hook = await mount(remote);
    remote.hold = new Set(['post']);
    await act(async () => { hook.result.current.thread.post('hello', null); });
    await hook.rerender({ target: OTHER });
    await settle();
    await remote.refuse('post');
    expect(ids(hook.result.current.thread.items)).toEqual(['d1', 'd2']);
    expect(mockShow).not.toHaveBeenCalled();
  });

  test('the new target shows nothing of the previous one before it loads', async () => {
    const remote = fakeRemote(base());
    const hook = await mount(remote);
    remote.hold = new Set(['count', 'comments']);
    renders = [];
    await hook.rerender({ target: OTHER });
    expect(hook.result.current.thread.status).toBe('loading');
    expect(hook.result.current.thread.items).toEqual([]);
    expect(renders.length).toBeGreaterThan(0);
    expect(renders.every((r) => r.appid === 6 && r.items.length === 0)).toBe(true);
  });
});

describe('post', () => {
  test('without an account: toast with Settings, nothing is written', async () => {
    mockSession = { uid: 'a1', anonymous: true, verified: false };
    mockIdentity = { status: 'none', username: null };
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.api.open(RPG); });
    let outcome: unknown;
    const accepted = jest.fn();
    await act(async () => { outcome = await result.current.thread.post('hello', null, accepted); });
    expect(outcome).toBe('skipped');
    expect(accepted).not.toHaveBeenCalled();
    expect(nonRead(remote)).toEqual([]);
    expect(mockShow).toHaveBeenCalledWith('Create an account to comment', { label: 'Settings', onPress: expect.any(Function) });
    expect(result.current.api.target).toEqual(RPG);
    await act(async () => { mockShow.mock.calls[0][1].onPress(); });
    // The sheet closes before Settings opens, so Settings is not left underneath it.
    expect(result.current.api.target).toBeNull();
    expect(mockPush).toHaveBeenCalledWith('/settings');
  });

  test('an unverified account is told to verify and nothing is written', async () => {
    mockSession = { uid: 'u1', anonymous: false, verified: false };
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.api.open(RPG); });
    let outcome: unknown;
    await act(async () => { outcome = await result.current.thread.post('hello', null, jest.fn()); });
    expect(outcome).toBe('skipped');
    expect(nonRead(remote)).toEqual([]);
    expect(result.current.thread.canWrite).toBe(false);
    expect(mockShow).toHaveBeenCalledWith('Verify your email to comment', { label: 'Settings', onPress: expect.any(Function) });
    await act(async () => { mockShow.mock.calls[0][1].onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/settings');
  });

  test('without a username asks for one; cancelling writes nothing', async () => {
    mockIdentity = { status: 'ready', username: null };
    mockRequire.mockResolvedValue(null);
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    let outcome: unknown;
    const accepted = jest.fn();
    await act(async () => { outcome = await result.current.thread.post('hello', null, accepted); });
    await settle();
    expect(outcome).toBe('skipped');
    expect(accepted).not.toHaveBeenCalled();
    expect(mockRequire).toHaveBeenCalledTimes(1);
    expect(nonRead(remote)).toEqual([]);
    expect(ids(result.current.thread.items)).toEqual(['c1', 'c2']);
  });

  test('without a username who picks one posts with that name', async () => {
    mockIdentity = { status: 'ready', username: null };
    mockRequire.mockResolvedValue('pepe');
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.post('hello', null); });
    await settle();
    expect(nonRead(remote)).toEqual(['post:5::hello']);
    expect(result.current.thread.items[0]).toMatchObject({ id: 'u1_1', username: 'pepe' });
  });

  test('blank text and 501 characters are not sent; 500 are, as typed', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    const outcomes: unknown[] = [];
    await act(async () => { outcomes.push(await result.current.thread.post('  \n  ', null)); });
    await act(async () => { outcomes.push(await result.current.thread.post('x'.repeat(501), null)); });
    expect(outcomes).toEqual(['skipped', 'skipped']);
    expect(nonRead(remote)).toEqual([]);
    await act(async () => { result.current.thread.post(` ${'x'.repeat(500)} `, null); });
    await settle();
    expect(nonRead(remote)).toEqual([`post:5:: ${'x'.repeat(500)} `]);
  });

  test('a second post in the same game within 10 s shows a toast and writes nothing', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.post('one', null); });
    await settle();
    clockNow = NOW + 9_999;
    let outcome: unknown;
    const accepted = jest.fn();
    await act(async () => { outcome = await result.current.thread.post('two', null, accepted); });
    await settle();
    expect(outcome).toBe('skipped');
    expect(accepted).not.toHaveBeenCalled();
    expect(mockShow).toHaveBeenCalledWith('Wait a few seconds');
    expect(nonRead(remote)).toEqual(['post:5::one']);
    clockNow = NOW + 10_000;
    await act(async () => { result.current.thread.post('two', null); });
    await settle();
    expect(nonRead(remote)).toEqual(['post:5::one', 'post:5::two']);
  });

  test('two fast sends post a single comment', async () => {
    const remote = fakeRemote(base());
    remote.hold = new Set(['post']);
    const { result } = await mount(remote);
    await act(async () => {
      result.current.thread.post('hello', null);
      result.current.thread.post('hello', null);
    });
    await act(async () => { result.current.thread.post('hello', null); });
    expect(nonRead(remote)).toEqual(['post:5::hello']);
    expect(result.current.thread.count).toBe(8);
    expect(result.current.thread.items.filter((c) => c.text === 'hello')).toHaveLength(1);
    await remote.release('post');
    expect(result.current.thread.posting).toBe(false);
    expect(nonRead(remote)).toEqual(['post:5::hello']);
  });

  test('appears at once on top with count + 1, and takes the server id when it succeeds', async () => {
    const remote = fakeRemote(base());
    remote.hold = new Set(['post']);
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.post('  hello  ', null); });
    expect(result.current.thread.posting).toBe(true);
    expect(result.current.thread.count).toBe(8);
    expect(result.current.thread.items[0]).toMatchObject({ uid: 'u1', username: 'juan', text: 'hello', parent: null, deleted: false });
    expect(ids(result.current.thread.items).slice(1)).toEqual(['c1', 'c2']);
    await remote.release('post');
    expect(result.current.thread.posting).toBe(false);
    expect(ids(result.current.thread.items)).toEqual(['u1_1', 'c1', 'c2']);
    expect(result.current.thread.count).toBe(8);
  });

  test('a successful post calls onAccepted when the item appears and resolves posted', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    let outcome: unknown;
    const accepted = jest.fn();
    await act(async () => { outcome = await result.current.thread.post('hello', null, accepted); });
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(outcome).toBe('posted');
  });

  test('a rejected post disappears, the numbers go back and a toast says so', async () => {
    const remote = fakeRemote(base());
    remote.hold = new Set(['post']);
    const { result } = await mount(remote);
    let outcome: Promise<unknown> | undefined;
    const accepted = jest.fn();
    await act(async () => { outcome = result.current.thread.post('hello', null, accepted); });
    expect(accepted).toHaveBeenCalledTimes(1);
    await remote.refuse('post');
    await expect(outcome).resolves.toBe('failed');
    expect(ids(result.current.thread.items)).toEqual(['c1', 'c2']);
    expect(result.current.thread.count).toBe(7);
    expect(result.current.thread.posting).toBe(false);
    expect(mockShow).toHaveBeenCalledWith("Couldn't post your comment");
    // A failed post does not start the 10 s wait.
    await act(async () => { result.current.thread.post('again', null); });
    await settle();
    expect(nonRead(remote)).toEqual(['post:5::hello', 'post:5::again']);
  });

  test('a reply appears at the end of the shown replies and raises its parent', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.toggleReplies('c1'); });
    await settle();
    remote.hold = new Set(['post']);
    await act(async () => { result.current.thread.post('me too', 'c1'); });
    expect(result.current.thread.repliesOf('c1').map((c) => c.text)).toEqual(['text r1', 'text r2', 'me too']);
    expect(result.current.thread.items[0]).toMatchObject({ id: 'c1', replies: 3 });
    expect(result.current.thread.count).toBe(8);
    await remote.refuse('post');
    expect(ids(result.current.thread.repliesOf('c1'))).toEqual(['r1', 'r2']);
    expect(result.current.thread.items[0].replies).toBe(2);
    expect(result.current.thread.count).toBe(7);
  });

  test('a reply posted before its replies are loaded is not shown twice once they load', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.post('me too', 'c1'); });
    await settle();
    remote.games[5].replies.c1 = [reply('r1', 'c1'), { ...reply('u1_1', 'c1'), uid: 'u1', text: 'me too' }];
    await act(async () => { result.current.thread.toggleReplies('c1'); });
    await settle();
    expect(ids(result.current.thread.repliesOf('c1'))).toEqual(['r1', 'u1_1']);
  });

  test('records the comment signal once per game and session, and none without genres', async () => {
    const remote = fakeRemote(base());
    const hook = await mount(remote);
    await act(async () => { hook.result.current.thread.post('one', null); });
    await settle();
    clockNow = NOW + 20_000;
    await act(async () => { hook.result.current.thread.post('two', null); });
    await settle();
    expect(hook.result.current.profile.profile.weights).toEqual({ RPG: 3 });
    await hook.rerender({ target: { appid: 9, name: 'Gone', offCatalog: true } });
    await settle();
    await act(async () => { hook.result.current.thread.post('three', null); });
    await settle();
    expect(nonRead(remote)).toContain('post:9::three');
    expect(hook.result.current.profile.profile.weights).toEqual({ RPG: 3 });
  });
});

describe('remove', () => {
  test('marks it deleted at once with count - 1; a failure restores it with a toast', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    remote.hold = new Set(['remove']);
    await act(async () => { result.current.thread.remove('c2', null); });
    expect(ids(result.current.thread.items)).toEqual(['c1']);
    expect(result.current.thread.count).toBe(6);
    await remote.refuse('remove');
    expect(ids(result.current.thread.items)).toEqual(['c1', 'c2']);
    expect(result.current.thread.items[1]).toMatchObject({ text: 'text c2', deleted: false });
    expect(result.current.thread.count).toBe(7);
    expect(mockShow).toHaveBeenCalledWith("Couldn't delete the comment");
  });

  test('a deleted comment with visible replies stays as deleted; removing a reply lowers its parent', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.toggleReplies('c1'); });
    await settle();
    await act(async () => { result.current.thread.remove('c1', null); });
    await settle();
    expect(result.current.thread.items[0]).toMatchObject({ id: 'c1', deleted: true, text: '' });
    await act(async () => { result.current.thread.remove('r1', 'c1'); });
    await settle();
    expect(ids(result.current.thread.repliesOf('c1'))).toEqual(['r2']);
    expect(result.current.thread.items[0].replies).toBe(1);
    await act(async () => { result.current.thread.remove('r2', 'c1'); });
    await settle();
    expect(ids(result.current.thread.items)).toEqual(['c2']);
    expect(result.current.thread.count).toBe(4);
    expect(nonRead(remote)).toEqual(['remove:5::c1', 'remove:5:c1:r1', 'remove:5:c1:r2']);
  });

  test('removing the last visible comment leaves an empty thread, not a gap', async () => {
    const remote = fakeRemote({ 5: { count: 1, comments: [item('mine', { uid: 'u1' })], replies: {} } });
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.remove('mine', null); });
    await settle();
    expect(result.current.thread.items).toEqual([]);
    expect(result.current.thread.count).toBe(0);
  });

  test('removing your own fresh post works with its server id', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.post('oops', null); });
    await settle();
    await act(async () => { result.current.thread.remove('u1_1', null); });
    await settle();
    expect(ids(result.current.thread.items)).toEqual(['c1', 'c2']);
    expect(result.current.thread.count).toBe(7);
  });
});

describe('toggleLike', () => {
  test('likes at once with likes + 1 and writes; unliking goes back', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.toggleLike('c2', null); });
    expect(result.current.thread.isLiked('c2', null)).toBe(true);
    expect(result.current.thread.items[1].likes).toBe(2);
    await settle();
    expect(nonRead(remote)).toEqual(['like:5_c2']);
    await act(async () => { result.current.thread.toggleLike('c2', null); });
    await settle();
    expect(result.current.thread.isLiked('c2', null)).toBe(false);
    expect(result.current.thread.items[1].likes).toBe(1);
    expect(nonRead(remote)).toEqual(['like:5_c2', 'unlike:5_c2']);
  });

  test('a comment liked before shows liked, and unliking it shows one less', async () => {
    const remote = fakeRemote(base(), { u1: new Set(['5_c1']) });
    const { result } = await mount(remote);
    expect(result.current.thread.items[0].likes).toBe(3);
    await act(async () => { result.current.thread.toggleLike('c1', null); });
    expect(result.current.thread.items[0].likes).toBe(2);
  });

  test('fast taps: one write at a time, the last wanted state wins, never +2', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    remote.hold = new Set(['like', 'unlike']);
    for (let i = 0; i < 3; i += 1) await act(async () => { result.current.thread.toggleLike('c2', null); });
    expect(result.current.thread.items[1].likes).toBe(2);
    expect(nonRead(remote)).toEqual(['like:5_c2']);
    await remote.release('like');
    expect(nonRead(remote)).toEqual(['like:5_c2']);
    await act(async () => { result.current.thread.toggleLike('c2', null); });
    expect(result.current.thread.items[1].likes).toBe(1);
    await settle();
    expect(nonRead(remote)).toEqual(['like:5_c2', 'unlike:5_c2']);
    await remote.release('unlike');
    expect(result.current.thread.isLiked('c2', null)).toBe(false);
    expect(result.current.thread.items[1].likes).toBe(1);
  });

  test('a rejected like rolls back with a toast', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    remote.fail.add('like');
    await act(async () => { result.current.thread.toggleLike('c2', null); });
    await settle();
    expect(result.current.thread.isLiked('c2', null)).toBe(false);
    expect(result.current.thread.items[1].likes).toBe(1);
    expect(mockShow).toHaveBeenCalledWith("Couldn't save your like");
  });

  test('likes on replies use the reply key', async () => {
    const remote = fakeRemote(base(), { u1: new Set(['5_c1_r2']) });
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.toggleReplies('c1'); });
    await settle();
    expect(remote.calls).toContain('likedAmong:5:r1,r2');
    expect(result.current.thread.isLiked('r2', 'c1')).toBe(true);
    await act(async () => { result.current.thread.toggleLike('r1', 'c1'); });
    await settle();
    expect(nonRead(remote)).toEqual(['like:5_c1_r1']);
    expect(result.current.thread.repliesOf('c1')[0].likes).toBe(1);
  });

  test('without an account: toast, no write', async () => {
    mockSession = null;
    mockIdentity = { status: 'none', username: null };
    const remote = fakeRemote(base());
    const { result } = await mount(remote);
    await act(async () => { result.current.thread.toggleLike('c2', null); });
    expect(nonRead(remote)).toEqual([]);
    expect(mockShow).toHaveBeenCalledWith('Create an account to comment', { label: 'Settings', onPress: expect.any(Function) });
  });
});

describe('countFor', () => {
  test('the catalog number until the thread is read, then the live one for the rest of the session', async () => {
    const remote = fakeRemote(base());
    const hook = await mount(remote, null);
    const store = { appid: 9, name: 'Store', offCatalog: true as const };
    expect(hook.result.current.api.countFor(RPG)).toBe(7);
    expect(hook.result.current.api.countFor({ appid: 5, name: 'Quest' })).toBe(0);
    expect(hook.result.current.api.countFor(store)).toBeNull();
    remote.games[5].count = 12;
    await hook.rerender({ target: RPG });
    await settle();
    expect(hook.result.current.api.countFor(RPG)).toBe(12);
    await act(async () => { hook.result.current.thread.post('hi', null); });
    await settle();
    expect(hook.result.current.api.countFor(RPG)).toBe(13);
    await act(async () => { hook.result.current.thread.remove('c2', null); });
    await settle();
    expect(hook.result.current.api.countFor(RPG)).toBe(12);
    await hook.rerender({ target: null });
    expect(hook.result.current.api.countFor(RPG)).toBe(12);
    expect(hook.result.current.api.countFor(OTHER)).toBe(2);
    await hook.rerender({ target: store });
    await settle();
    expect(hook.result.current.api.countFor(store)).toBe(0);
  });

  test('open and close set the target', async () => {
    const remote = fakeRemote(base());
    const { result } = await mount(remote, null);
    expect(result.current.api.target).toBeNull();
    await act(async () => { result.current.api.open(RPG); });
    expect(result.current.api.target).toEqual(RPG);
    await act(async () => { result.current.api.close(); });
    expect(result.current.api.target).toBeNull();
  });

  test('a failure that lands after the thread was reopened does not move the newer count', async () => {
    const remote = fakeRemote(base());
    const hook = await mount(remote);
    remote.hold = new Set(['post']);
    await act(async () => { hook.result.current.thread.post('hi', null); });
    expect(hook.result.current.api.countFor(RPG)).toBe(8);
    await hook.rerender({ target: null });
    await hook.rerender({ target: RPG });
    await settle();
    expect(hook.result.current.api.countFor(RPG)).toBe(7);
    await remote.refuse('post');
    expect(hook.result.current.api.countFor(RPG)).toBe(7);
  });

  test('a failure after the sheet closed still corrects the live count', async () => {
    const remote = fakeRemote(base());
    const hook = await mount(remote);
    remote.hold = new Set(['post']);
    await act(async () => { hook.result.current.thread.post('hi', null); });
    await hook.rerender({ target: null });
    expect(hook.result.current.api.countFor(RPG)).toBe(8);
    await remote.refuse('post');
    expect(hook.result.current.api.countFor(RPG)).toBe(7);
  });
});

describe('signing out with the thread open', () => {
  test('no more writing and no hearts of the previous account', async () => {
    const remote = fakeRemote(base(), { u1: new Set(['5_c2']) });
    const hook = await mount(remote);
    expect(hook.result.current.thread.isLiked('c2', null)).toBe(true);
    mockSession = { uid: 'a2', anonymous: true, verified: false };
    mockIdentity = { status: 'none', username: null };
    renders = [];
    await hook.rerender({ target: RPG });
    expect(renders.length).toBeGreaterThan(0);
    expect(renders.some((r) => r.canWrite || r.liked)).toBe(false);
    expect(hook.result.current.thread.canWrite).toBe(false);
    expect(hook.result.current.thread.isLiked('c2', null)).toBe(false);
    await settle();
    expect(hook.result.current.thread.status).toBe('ready');
    expect(hook.result.current.thread.isLiked('c2', null)).toBe(false);
    expect(hook.result.current.thread.items[1].likes).toBe(1);
    await act(async () => { hook.result.current.thread.post('hello', null); });
    expect(nonRead(remote)).toEqual([]);
  });

  test('a like still in flight when signing out changes nothing afterwards', async () => {
    const remote = fakeRemote(base());
    const hook = await mount(remote);
    remote.hold = new Set(['like']);
    await act(async () => { hook.result.current.thread.toggleLike('c2', null); });
    mockSession = { uid: 'a2', anonymous: true, verified: false };
    mockIdentity = { status: 'none', username: null };
    await hook.rerender({ target: RPG });
    await settle();
    await remote.refuse('like');
    expect(hook.result.current.thread.isLiked('c2', null)).toBe(false);
    expect(hook.result.current.thread.items[1].likes).toBe(1);
    expect(mockShow).not.toHaveBeenCalled();
  });
});
