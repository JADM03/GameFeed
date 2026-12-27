import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { ProfileProvider, useProfile } from '../src/feed/ProfileProvider';
import { LikesProvider, useLikes } from '../src/social/LikesProvider';
import type { LikesRemote } from '../src/social/likesRemote';
import { fingerprintOf } from '../src/sync/fingerprint';
import { game, memoryStore } from './helpers';

const mockPush = jest.fn();
const mockShow = jest.fn();
const mockRequire = jest.fn<Promise<string | null>, []>();
let mockSession: { uid: string; anonymous: boolean; verified: boolean } | null;
let mockIdentity: { status: 'none' | 'loading' | 'ready'; username: string | null };
let mockCatalog: { status: 'ready'; data: { catalog: { generatedAt: string; likesAt?: string } } } | { status: 'loading' };

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../src/components/Toast', () => ({ useToast: () => ({ show: mockShow }) }));
const mockDeleted: Array<(uid: string) => void> = [];
jest.mock('../src/auth/AuthProvider', () => ({
  useReadySession: () => mockSession, useAccountDeleted: (task: (uid: string) => void) => { mockDeleted.push(task); },
}));
jest.mock('../src/social/IdentityProvider', () => ({ useIdentity: () => ({ ...mockIdentity, requireUsername: mockRequire }) }));
jest.mock('../src/data/CatalogDataProvider', () => ({ useCatalog: () => mockCatalog }));
jest.mock('../src/settings/SettingsProvider', () => ({
  useCopy: () => jest.requireActual('../src/i18n/strings').en,
}));

const GEN = Date.parse('2026-12-10T00:00:00Z');
const NOW = GEN + 5000;
let clockNow = NOW;
// A catalog whose counts were read at likesAt (by default when it was generated); null: counts never read.
const readyAt = (generatedAt: number, likesAt: number | null = generatedAt): typeof mockCatalog => ({
  status: 'ready',
  data: { catalog: { generatedAt: new Date(generatedAt).toISOString(), ...(likesAt !== null ? { likesAt: new Date(likesAt).toISOString() } : {}) } },
});

interface Deferred { resolve(): void; reject(e: Error): void }
interface FakeRemote extends LikesRemote {
  calls: string[];
  pending: Deferred[];
  server: Record<string, Record<string, number>>;
  hold: boolean;
  failNext: boolean;
  write(label: string, apply: () => void): Promise<void>;
}
function fakeRemote(server: Record<string, Record<string, number>> = {}): FakeRemote {
  const r: FakeRemote = {
    calls: [], pending: [], server, hold: false, failNext: false,
    async check(uid) { return fingerprintOf(r.server[uid] ?? {}); },
    async pull(uid) { r.calls.push(`pull:${uid}`); return { ...(r.server[uid] ?? {}) }; },
    async like(uid, appid, now) { return r.write(`like:${appid}`, () => { (r.server[uid] ??= {})[String(appid)] = now; }); },
    async unlike(uid, appid) { return r.write(`unlike:${appid}`, () => { delete (r.server[uid] ??= {})[String(appid)]; }); },
    write(label: string, apply: () => void) {
      r.calls.push(label);
      if (r.failNext) { r.failNext = false; return Promise.reject(new Error('denied')); }
      if (!r.hold) { apply(); return Promise.resolve(); }
      return new Promise<void>((resolve, reject) => { r.pending.push({ resolve: () => { apply(); resolve(); }, reject }); });
    },
  };
  return r;
}

const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });
const both = () => ({ likes: useLikes(), profile: useProfile() });
const wrapperFor = (remote: LikesRemote, store = memoryStore()) =>
  ({ children }: { children: ReactNode }) => (
    <ProfileProvider store={memoryStore()}>
      <LikesProvider remote={remote} store={store} now={() => clockNow}>{children}</LikesProvider>
    </ProfileProvider>
  );
const g = game({ appid: 5, genres: ['RPG'], likes: 10 });

beforeEach(() => {
  jest.clearAllMocks();
  clockNow = NOW;
  mockSession = { uid: 'u1', anonymous: false, verified: true };
  mockIdentity = { status: 'ready', username: 'juan' };
  mockCatalog = readyAt(GEN);
  mockRequire.mockResolvedValue('juan');
});

async function mount(remote: FakeRemote, store = memoryStore()) {
  const hook = await renderHook(both, { wrapper: wrapperFor(remote, store) });
  await settle();
  return hook;
}

test('toggle likes at once, counts +1, writes, and records a like signal', async () => {
  const remote = fakeRemote();
  const { result } = await mount(remote);
  expect(result.current.likes.count(g)).toBe(10);
  await act(async () => { result.current.likes.toggle(g); });
  expect(result.current.likes.isLiked(5)).toBe(true);
  expect(result.current.likes.count(g)).toBe(11);
  await settle();
  expect(remote.calls).toContain('like:5');
  expect(remote.server.u1['5']).toBe(NOW);
  expect(result.current.profile.profile.weights).toEqual({ RPG: 3 });
});

test('unliking removes the like, writes, and records nothing', async () => {
  const remote = fakeRemote({ u1: { '5': GEN - 10 } });
  const { result } = await mount(remote);
  expect(result.current.likes.isLiked(5)).toBe(true);
  await act(async () => { result.current.likes.toggle(g); });
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(result.current.likes.count(g)).toBe(9);
  await settle();
  expect(remote.calls).toContain('unlike:5');
  expect(result.current.profile.profile.weights).toEqual({});
});

test('a rejected write rolls back and shows the failure toast', async () => {
  const remote = fakeRemote();
  const { result } = await mount(remote);
  remote.hold = true;
  await act(async () => { result.current.likes.toggle(g); });
  expect(result.current.likes.isLiked(5)).toBe(true);
  await act(async () => { remote.pending.shift()!.reject(new Error('denied')); });
  await settle();
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(result.current.likes.count(g)).toBe(10);
  expect(mockShow).toHaveBeenCalledWith("Couldn't save your like");
});

test('a rejected unlike rolls back to liked', async () => {
  const remote = fakeRemote({ u1: { '5': GEN - 10 } });
  const { result } = await mount(remote);
  remote.failNext = true;
  await act(async () => { result.current.likes.toggle(g); });
  await settle();
  expect(result.current.likes.isLiked(5)).toBe(true);
  expect(result.current.likes.count(g)).toBe(10);
});

test('two fast taps end in the second tap state, one write per settled state, count moves at most 1', async () => {
  const remote = fakeRemote();
  remote.hold = true;
  const { result } = await mount(remote);
  await act(async () => { result.current.likes.toggle(g); });
  await act(async () => { result.current.likes.toggle(g); });
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(result.current.likes.count(g)).toBe(10);
  expect(remote.calls.filter((c) => c !== 'pull:u1')).toEqual(['like:5']);
  await act(async () => { remote.pending.shift()!.resolve(); });
  await settle();
  expect(remote.calls.filter((c) => c !== 'pull:u1')).toEqual(['like:5', 'unlike:5']);
  await act(async () => { remote.pending.shift()!.resolve(); });
  await settle();
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(remote.server.u1['5']).toBeUndefined();
});

test('three taps while a write is in flight send only the final state, once', async () => {
  const remote = fakeRemote();
  remote.hold = true;
  const { result } = await mount(remote);
  for (let i = 0; i < 3; i += 1) await act(async () => { result.current.likes.toggle(g); });
  await act(async () => { remote.pending.shift()!.resolve(); });
  await settle();
  expect(remote.calls.filter((c) => c !== 'pull:u1')).toEqual(['like:5']);
  expect(remote.pending).toHaveLength(0);
  expect(result.current.likes.isLiked(5)).toBe(true);
});

test('a write that fails while a newer tap waits rolls back to the server state, and the failed tap sends nothing more', async () => {
  const remote = fakeRemote();
  remote.hold = true;
  const { result } = await mount(remote);
  await act(async () => { result.current.likes.toggle(g); });
  await act(async () => { result.current.likes.toggle(g); });
  await act(async () => { remote.pending.shift()!.reject(new Error('x')); });
  await settle();
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(remote.calls.filter((c) => c !== 'pull:u1')).toEqual(['like:5']);
});

test('pull on sign-in fills liked; the stored state shows before the pull answers', async () => {
  const remote = fakeRemote({ u1: { '7': 100 } });
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  const pull = remote.pull.bind(remote);
  remote.pull = async (u) => { await gate; return pull(u); };
  const store = memoryStore({ 'likes:v1:u1': JSON.stringify({ liked: { '5': 50 }, unliked: {} }) });
  const { result } = await mount(remote, store);
  expect(result.current.likes.isLiked(5)).toBe(true);
  expect(result.current.likes.isLiked(7)).toBe(false);
  release();
  await settle();
  expect(result.current.likes.isLiked(7)).toBe(true);
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(JSON.parse((await store.getItem('likes:v1:u1')) as string).liked).toEqual({ '7': 100 });
});

test('anonymous: no write, no pull, toast with Settings action that opens /settings', async () => {
  mockSession = { uid: 'a1', anonymous: true, verified: false };
  mockIdentity = { status: 'none', username: null };
  const remote = fakeRemote();
  const { result } = await mount(remote);
  await act(async () => { result.current.likes.toggle(g); });
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(remote.calls).toEqual([]);
  expect(mockShow).toHaveBeenCalledWith('Create an account to like', { label: 'Settings', onPress: expect.any(Function) });
  mockShow.mock.calls[0][1].onPress();
  expect(mockPush).toHaveBeenCalledWith('/settings');
  expect(result.current.profile.profile.weights).toEqual({});
});

test('an unverified account cannot like and is told to verify', async () => {
  mockSession = { uid: 'u1', anonymous: false, verified: false };
  const remote = fakeRemote();
  const { result } = await mount(remote);
  await act(async () => { result.current.likes.toggle(g); });
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(remote.calls).toEqual([]);
  expect(mockShow).toHaveBeenCalledWith('Verify your email to like', { label: 'Settings', onPress: expect.any(Function) });
  mockShow.mock.calls[0][1].onPress();
  expect(mockPush).toHaveBeenCalledWith('/settings');
});

test('an anonymous session is still told to sign up', async () => {
  mockSession = { uid: 'a1', anonymous: true, verified: false };
  mockIdentity = { status: 'none', username: null };
  const { result } = await mount(fakeRemote());
  await act(async () => { result.current.likes.toggle(g); });
  expect(mockShow).toHaveBeenCalledWith('Create an account to like', expect.anything());
});

test('no session at all behaves like anonymous', async () => {
  mockSession = null;
  mockIdentity = { status: 'none', username: null };
  const remote = fakeRemote();
  const { result } = await mount(remote);
  await act(async () => { result.current.likes.toggle(g); });
  expect(remote.calls).toEqual([]);
  expect(mockShow).toHaveBeenCalledTimes(1);
});

test('registered without a username asks for one first; cancelling writes nothing', async () => {
  mockIdentity = { status: 'ready', username: null };
  mockRequire.mockResolvedValue(null);
  const remote = fakeRemote();
  const { result } = await mount(remote);
  await act(async () => { result.current.likes.toggle(g); });
  await settle();
  expect(mockRequire).toHaveBeenCalledTimes(1);
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(remote.calls.filter((c) => c !== 'pull:u1')).toEqual([]);
  expect(mockShow).not.toHaveBeenCalled();
});

test('registered without a username who picks one continues with the like', async () => {
  mockIdentity = { status: 'ready', username: null };
  mockRequire.mockResolvedValue('juan');
  const remote = fakeRemote();
  const { result } = await mount(remote);
  await act(async () => { result.current.likes.toggle(g); });
  await settle();
  expect(result.current.likes.isLiked(5)).toBe(true);
  expect(remote.calls).toContain('like:5');
});

test('signing out with a write in flight: the anonymous session has no likes and the late result is ignored', async () => {
  const remote = fakeRemote();
  const store = memoryStore();
  const hook = await mount(remote, store);
  remote.hold = true;
  await act(async () => { hook.result.current.likes.toggle(g); });
  expect(hook.result.current.likes.isLiked(5)).toBe(true);
  mockSession = { uid: 'a2', anonymous: true, verified: false };
  mockIdentity = { status: 'none', username: null };
  await hook.rerender({});
  await settle();
  expect(hook.result.current.likes.isLiked(5)).toBe(false);
  await act(async () => { remote.pending.shift()!.reject(new Error('late')); });
  await settle();
  expect(hook.result.current.likes.isLiked(5)).toBe(false);
  expect(mockShow).not.toHaveBeenCalled();
  expect(await store.getItem('likes:v1:a2')).toBeNull();
});

test('switching accounts loads the new uid state, not the previous one', async () => {
  const remote = fakeRemote({ u1: { '5': 50 }, u2: { '9': 1 } });
  const store = memoryStore({ 'likes:v1:u1': JSON.stringify({ liked: { '5': 50 }, unliked: {} }) });
  const hook = await mount(remote, store);
  expect(hook.result.current.likes.isLiked(5)).toBe(true);
  mockSession = { uid: 'u2', anonymous: false, verified: true };
  await hook.rerender({});
  await settle();
  expect(hook.result.current.likes.isLiked(5)).toBe(false);
  expect(hook.result.current.likes.isLiked(9)).toBe(true);
});

test('count uses likesAt of the ready catalog, 0 while it is not ready, and a missing likes as 0', async () => {
  mockCatalog = { status: 'loading' };
  const remote = fakeRemote({ u1: { '5': 10 } });
  const { result } = await mount(remote);
  // generatedAt 0: the like (at 10) is newer than the catalog, so +1.
  expect(result.current.likes.count(g)).toBe(11);
  expect(result.current.likes.count({ appid: 6 })).toBe(0);
});

test('a like removed on this device leaves a tombstone that survives liking again', async () => {
  const remote = fakeRemote({ u1: { '5': GEN - 10 } });
  const store = memoryStore();
  const { result } = await mount(remote, store);
  await act(async () => { result.current.likes.toggle(g); });
  await settle();
  const tomb = { likedAt: GEN - 10, unlikedAt: NOW };
  expect(JSON.parse((await store.getItem('likes:v1:u1')) as string).unliked).toEqual({ '5': tomb });
  expect(result.current.likes.count(g)).toBe(9);
  clockNow = NOW + 100;
  await act(async () => { result.current.likes.toggle(g); });
  await settle();
  const saved = JSON.parse((await store.getItem('likes:v1:u1')) as string);
  expect(saved.unliked).toEqual({ '5': tomb });
  expect(saved.liked).toEqual({ '5': NOW + 100 });
  expect(remote.server.u1['5']).toBe(NOW + 100);
  expect(result.current.likes.count(g)).toBe(10);
});

describe('the count follows a catalog that changes', () => {
  const five = game({ appid: 5, genres: ['RPG'], likes: 5 });
  const four = game({ appid: 5, genres: ['RPG'], likes: 4 });

  test('after an unlike, a newer catalog that excludes it keeps showing the catalog count, also after a restart', async () => {
    const remote = fakeRemote({ u1: { '5': GEN - 10 } });
    const store = memoryStore();
    const hook = await mount(remote, store);
    expect(hook.result.current.likes.count(five)).toBe(5);
    await act(async () => { hook.result.current.likes.toggle(five); });
    await settle();
    expect(hook.result.current.likes.count(five)).toBe(4);
    mockCatalog = readyAt(NOW + 1000);
    await hook.rerender({});
    expect(hook.result.current.likes.count(four)).toBe(4);
    await hook.unmount();
    const again = await mount(remote, store);
    expect(again.result.current.likes.count(four)).toBe(4);
  });

  test('re-liking on the same catalog shows the catalog count again', async () => {
    const remote = fakeRemote({ u1: { '5': GEN - 10 } });
    const { result } = await mount(remote);
    await act(async () => { result.current.likes.toggle(five); });
    await settle();
    clockNow = NOW + 100;
    await act(async () => { result.current.likes.toggle(five); });
    await settle();
    expect(result.current.likes.count(five)).toBe(5);
  });

  test('re-liking after a newer catalog that excludes the like shows its count plus one', async () => {
    const remote = fakeRemote({ u1: { '5': GEN - 10 } });
    const hook = await mount(remote);
    await act(async () => { hook.result.current.likes.toggle(five); });
    await settle();
    mockCatalog = readyAt(NOW + 1000);
    await hook.rerender({});
    clockNow = NOW + 2000;
    await act(async () => { hook.result.current.likes.toggle(four); });
    await settle();
    expect(hook.result.current.likes.count(four)).toBe(5);
    mockCatalog = readyAt(NOW + 3000);
    await hook.rerender({});
    expect(hook.result.current.likes.count({ ...four, likes: 5 })).toBe(5);
  });

  test('unlike, like and unlike again on the same catalog still shows one less', async () => {
    const remote = fakeRemote({ u1: { '5': GEN - 10 } });
    const { result } = await mount(remote);
    for (let i = 0; i < 3; i += 1) {
      clockNow = NOW + i * 100;
      await act(async () => { result.current.likes.toggle(five); });
      await settle();
    }
    expect(result.current.likes.isLiked(5)).toBe(false);
    expect(result.current.likes.count(five)).toBe(4);
  });

  test('a failed re-like ends at the unliked count', async () => {
    const remote = fakeRemote({ u1: { '5': GEN - 10 } });
    const { result } = await mount(remote);
    await act(async () => { result.current.likes.toggle(five); });
    await settle();
    clockNow = NOW + 100;
    remote.failNext = true;
    await act(async () => { result.current.likes.toggle(five); });
    await settle();
    expect(result.current.likes.isLiked(5)).toBe(false);
    expect(result.current.likes.count(five)).toBe(4);
  });

  test('a failed unlike goes back to the catalog count', async () => {
    const remote = fakeRemote({ u1: { '5': GEN - 10 } });
    const { result } = await mount(remote);
    remote.failNext = true;
    await act(async () => { result.current.likes.toggle(five); });
    await settle();
    expect(result.current.likes.isLiked(5)).toBe(true);
    expect(result.current.likes.count(five)).toBe(5);
  });

  test('a like made between generatedAt and likesAt is not added on top of the count that includes it', async () => {
    mockCatalog = readyAt(GEN, GEN + 2000);
    const remote = fakeRemote({ u1: { '5': GEN + 1000 } });
    const { result } = await mount(remote);
    expect(result.current.likes.count(game({ appid: 5, likes: 11 }))).toBe(11);
    expect(result.current.likes.count(game({ appid: 5, likes: 11 }))).not.toBe(12);
  });
});

test('a catalog whose counts were never read (no likesAt) still adds your own like, even if it is newer than the like', async () => {
  mockCatalog = readyAt(NOW + 1000, null);
  const remote = fakeRemote({ u1: { '5': NOW - 100 } });
  const { result } = await mount(remote);
  expect(result.current.likes.count(game({ appid: 5, likes: 0 }))).toBe(1);
});

test('a game that is not in the catalog shows only your own like, whatever the catalog date', async () => {
  const remote = fakeRemote({ u1: { '5': GEN - 10 } });
  const { result } = await mount(remote);
  const live = { ...game({ appid: 5, likes: 0 }), offCatalog: true as const };
  expect(result.current.likes.count(live)).toBe(1);
  await act(async () => { result.current.likes.toggle(live); });
  await settle();
  expect(result.current.likes.count(live)).toBe(0);
  expect(result.current.likes.count({ ...live, appid: 6 })).toBe(0);
});

test('rapid like, unlike, like records the like signal once', async () => {
  const remote = fakeRemote();
  remote.hold = true;
  const { result } = await mount(remote);
  for (let i = 0; i < 3; i += 1) await act(async () => { result.current.likes.toggle(g); });
  expect(result.current.profile.profile.weights).toEqual({ RPG: 3 });
});

describe('asking before reading the likes', () => {
  const stored = (liked: Record<string, number>) => memoryStore({ 'likes:v1:u1': JSON.stringify({ liked, unliked: {} }) });

  test('the same likes as on this device: the list is not read, and unliking still works', async () => {
    const remote = fakeRemote({ u1: { '5': 50, '7': 70 } });
    const { result } = await mount(remote, stored({ '5': 50, '7': 70 }));
    expect(remote.calls).toEqual([]);
    expect(result.current.likes.isLiked(7)).toBe(true);
    await act(async () => { result.current.likes.toggle(g); });
    await settle();
    expect(remote.calls).toEqual(['unlike:5']);
    expect(remote.server.u1).toEqual({ '7': 70 });
  });

  test('a like made or removed elsewhere reads the list', async () => {
    const remote = fakeRemote({ u1: { '7': 70 } });
    const { result } = await mount(remote, stored({ '5': 70 , '7': 70 }));
    expect(remote.calls).toEqual(['pull:u1']);
    expect(result.current.likes.isLiked(5)).toBe(false);
  });

  test('when the question fails the list is read', async () => {
    const remote = fakeRemote({ u1: { '5': 50 } });
    remote.check = () => Promise.reject(new Error('aggregation unavailable'));
    await mount(remote, stored({ '5': 50 }));
    expect(remote.calls).toEqual(['pull:u1']);
  });
});

test('deleting the account forgets its likes on this device, and only its own', async () => {
  const store = memoryStore({ 'likes:v1:gone': '{}', 'likes:v1:other': '{}' });
  await renderHook(both, { wrapper: wrapperFor(fakeRemote(), store) });
  await settle();
  await act(async () => { mockDeleted.forEach((task) => task('gone')); });
  expect(await store.getItem('likes:v1:gone')).toBeNull();
  expect(await store.getItem('likes:v1:other')).toBe('{}');
});
