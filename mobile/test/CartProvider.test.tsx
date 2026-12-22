import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { CartProvider, useCart } from '../src/cart/CartProvider';
import type { KeyValueStore } from '../src/data/catalogClient';
import { ProfileProvider, useProfile } from '../src/feed/ProfileProvider';
import { fakeAppState, game, item, memoryStore } from './helpers';

let app: ReturnType<typeof fakeAppState>;
beforeEach(() => { jest.useFakeTimers(); app = fakeAppState(); });
afterEach(() => { app.restore(); jest.useRealTimers(); });

const wrapperFor = (store: KeyValueStore, profileStore: KeyValueStore = memoryStore()) =>
  ({ children }: { children: ReactNode }) => (
    <ProfileProvider store={profileStore}><CartProvider store={store} now={() => 7}>{children}</CartProvider></ProfileProvider>
  );
const both = () => ({ cart: useCart(), profile: useProfile() });

test('persists and restores; add records the cart signal once', async () => {
  const store = memoryStore();
  const first = await renderHook(both, { wrapper: wrapperFor(store) });
  const g = game({ appid: 5, genres: ['RPG'] });
  await act(async () => { first.result.current.cart.add(g, undefined, 'EUR'); });
  await act(async () => { first.result.current.cart.add(g, undefined, 'EUR'); });
  expect(first.result.current.profile.profile.weights).toEqual({ RPG: 3 });
  await act(async () => { jest.advanceTimersByTime(600); });
  expect(JSON.parse((await store.getItem('cart:v1')) as string)['5']).toMatchObject({ appid: 5, deleted: false });
  await first.unmount();

  const second = await renderHook(both, { wrapper: wrapperFor(store) });
  await act(async () => { await Promise.resolve(); });
  expect(second.result.current.cart.count).toBe(1);
  expect(second.result.current.cart.has(5)).toBe(true);
});

test('toggle removes then re-adds; removing does not record a signal', async () => {
  const { result } = await renderHook(both, { wrapper: wrapperFor(memoryStore()) });
  const g = game({ appid: 5, genres: ['RPG'] });
  await act(async () => { result.current.cart.toggle(g, undefined, 'EUR'); });
  await act(async () => { result.current.cart.toggle(g, undefined, 'EUR'); });
  expect(result.current.cart.has(5)).toBe(false);
  expect(result.current.profile.profile.weights).toEqual({ RPG: 3 });
  await act(async () => { result.current.cart.toggle(g, undefined, 'EUR'); });
  expect(result.current.cart.has(5)).toBe(true);
  expect(result.current.profile.profile.weights).toEqual({ RPG: 6 });
});

test('actions before load apply on top of stored cart; no save before load; flush on background', async () => {
  let resolveLoad: (v: string | null) => void = () => {};
  const setItem = jest.fn(async () => {});
  const store: KeyValueStore = {
    getItem: () => new Promise<string | null>((r) => { resolveLoad = r; }),
    setItem, removeItem: async () => {},
  };
  const { result } = await renderHook(both, { wrapper: wrapperFor(store) });
  await act(async () => { result.current.cart.add(game({ appid: 2 }), undefined, 'EUR'); });
  await act(async () => { jest.advanceTimersByTime(5000); });
  await act(async () => app.emit('background'));
  expect(setItem).not.toHaveBeenCalled();

  await act(async () => { resolveLoad(JSON.stringify({ 1: item(1, { addedAt: 1 }) })); });
  expect(result.current.cart.items.map((i) => i.appid).sort()).toEqual([1, 2]);
  await act(async () => { result.current.cart.markCarried(1); });
  await act(async () => app.emit('background'));
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(JSON.parse((setItem.mock.calls[0] as unknown as [string, string])[1])['1'].carriedAt).toBe(7);
});

describe('actions made before the stored cart loads', () => {
  const stored = { 2: item(2, { addedAt: 1, priceAtAdd: { final: 900, currency: 'EUR', formatted: '9' } }) };
  function deferredStore(raw: string | null) {
    let resolveLoad: () => void = () => {};
    const base = memoryStore();
    const store: KeyValueStore = {
      getItem: () => new Promise<string | null>((r) => { resolveLoad = () => r(raw); }),
      setItem: base.setItem, removeItem: base.removeItem,
    };
    return { store, load: () => act(async () => { resolveLoad(); }) };
  }

  test('adding a game already stored does not record a signal nor change it', async () => {
    const { store, load } = deferredStore(JSON.stringify(stored));
    const { result } = await renderHook(both, { wrapper: wrapperFor(store) });
    await act(async () => { result.current.cart.add(game({ appid: 2, genres: ['RPG'] }), undefined, 'EUR'); });
    await load();
    expect(result.current.profile.profile.weights).toEqual({});
    expect(result.current.cart.state['2'].priceAtAdd?.final).toBe(900);
  });

  test('toggling a stored game before load removes it', async () => {
    const { store, load } = deferredStore(JSON.stringify(stored));
    const { result } = await renderHook(both, { wrapper: wrapperFor(store) });
    await act(async () => { result.current.cart.toggle(game({ appid: 2 }), undefined, 'EUR'); });
    await load();
    expect(result.current.cart.state['2']).toMatchObject({ deleted: true });
    expect(result.current.cart.has(2)).toBe(false);
  });

  test('adding to an empty store before load records the signal once', async () => {
    const { store, load } = deferredStore(null);
    const { result } = await renderHook(both, { wrapper: wrapperFor(store) });
    await act(async () => { result.current.cart.add(game({ appid: 3, genres: ['RPG'] }), undefined, 'EUR'); });
    await load();
    expect(result.current.profile.profile.weights).toEqual({ RPG: 3 });
    expect(result.current.cart.has(3)).toBe(true);
  });
});

describe('sync with the remote cart', () => {
  const { AuthProvider, useAuth } = require('../src/auth/AuthProvider') as typeof import('../src/auth/AuthProvider');
  const { fakeAuthService, fakeCartRemote } = require('./helpers') as typeof import('./helpers');
  type Remote = ReturnType<typeof fakeCartRemote>;
  type Auth = ReturnType<typeof fakeAuthService>;

  const syncWrapper = (auth: Auth, remote: Remote, store: KeyValueStore = memoryStore(), profileStore: KeyValueStore = memoryStore()) =>
    ({ children }: { children: ReactNode }) => (
      <AuthProvider service={auth}>
        <ProfileProvider store={profileStore}>
          <CartProvider store={store} remote={remote} now={() => 7}>{children}</CartProvider>
        </ProfileProvider>
      </AuthProvider>
    );
  const all = () => ({ cart: useCart(), profile: useProfile(), auth: useAuth() });
  const settle = () => act(async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); });
  const storedCart = (cart: Record<string, unknown>) => memoryStore({ 'cart:v1': JSON.stringify(cart) });

  test('syncs once auth is ready: remote items arrive, local ones are pushed, no profile signal', async () => {
    const remote = fakeCartRemote({ 'anon-1': { '3': item(3, { updatedAt: 7, addedAt: 2 }) } });
    const { result } = await renderHook(all, { wrapper: syncWrapper(fakeAuthService(), remote, storedCart({ 1: item(1, { updatedAt: 10, addedAt: 1 }) })) });
    await settle();
    expect(remote.pulls).toEqual(['anon-1']);
    expect(result.current.cart.items.map((i) => i.appid).sort()).toEqual([1, 3]);
    expect(remote.pushed).toEqual([[1]]);
    expect(result.current.profile.profile.weights).toEqual({});
  });

  test('an add made while the remote fails stays local and is pushed on the next sync', async () => {
    const remote = fakeCartRemote({}, { fail: true });
    const { result } = await renderHook(all, { wrapper: syncWrapper(fakeAuthService(), remote) });
    await settle();
    await act(async () => { result.current.cart.add(game({ appid: 5 }), undefined, 'EUR'); });
    await act(async () => { jest.advanceTimersByTime(2000); });
    await settle();
    expect(remote.pulls).toEqual(['anon-1', 'anon-1']);
    expect(result.current.cart.has(5)).toBe(true);

    remote.fail = false;
    await act(async () => app.emit('active'));
    await settle();
    expect(remote.pushed).toEqual([[5]]);
    expect(remote.data['anon-1']['5']).toMatchObject({ appid: 5, deleted: false });
  });

  const netSource = () => {
    const { NetworkProvider } = require('../src/net/NetworkProvider') as typeof import('../src/net/NetworkProvider');
    let cb: ((s: { isConnected: boolean | null; isInternetReachable: boolean | null }) => void) | null = null;
    return {
      NetworkProvider,
      source: { subscribe: (fn: NonNullable<typeof cb>) => { cb = fn; return () => { cb = null; }; }, refresh: async () => {} },
      emit: (isConnected: boolean) => cb?.({ isConnected, isInternetReachable: isConnected }),
    };
  };

  test('the network coming back runs the sync, once', async () => {
    const remote = fakeCartRemote({}, { fail: true });
    const net = netSource();
    const inner = syncWrapper(fakeAuthService(), remote);
    const wrapper = ({ children }: { children: ReactNode }) => <net.NetworkProvider source={net.source}>{inner({ children })}</net.NetworkProvider>;
    const { result } = await renderHook(all, { wrapper });
    await settle();
    await act(async () => { result.current.cart.add(game({ appid: 5 }), undefined, 'EUR'); });
    await act(async () => { jest.advanceTimersByTime(2000); });
    await settle();
    expect(remote.pulls).toEqual(['anon-1', 'anon-1']);
    remote.fail = false;
    await act(async () => net.emit(false));
    await settle();
    expect(remote.pulls).toHaveLength(2);
    await act(async () => net.emit(true));
    await settle();
    expect(remote.pulls).toHaveLength(3);
    expect(remote.pushed).toEqual([[5]]);
  });

  test('changes are debounced: several quick changes make one sync', async () => {
    const remote = fakeCartRemote();
    const { result } = await renderHook(all, { wrapper: syncWrapper(fakeAuthService(), remote) });
    await settle();
    await act(async () => { result.current.cart.add(game({ appid: 5 }), undefined, 'EUR'); });
    await act(async () => { jest.advanceTimersByTime(1000); });
    await act(async () => { result.current.cart.add(game({ appid: 6 }), undefined, 'EUR'); });
    await act(async () => { jest.advanceTimersByTime(1999); });
    expect(remote.checks).toEqual([]);
    await act(async () => { jest.advanceTimersByTime(1); });
    await settle();
    expect(remote.checks).toEqual(['anon-1']);
    expect(remote.pulls).toEqual(['anon-1']);
    expect(remote.pushed).toEqual([[5, 6]]);
  });

  test('a change during a sync is kept and synced afterwards, without looping', async () => {
    const remote = fakeCartRemote({ 'anon-1': { '3': item(3, { updatedAt: 4 }) } });
    const release = remote.pause();
    const { result } = await renderHook(all, { wrapper: syncWrapper(fakeAuthService(), remote) });
    await settle();
    expect(remote.pulls).toEqual(['anon-1']);
    await act(async () => { result.current.cart.add(game({ appid: 5 }), undefined, 'EUR'); });
    await act(async () => { jest.advanceTimersByTime(2000); });
    expect(remote.pulls).toEqual(['anon-1']);           // never two syncs at once
    await act(async () => { release(); });
    await settle();
    expect(result.current.cart.items.map((i) => i.appid).sort()).toEqual([3, 5]);
    expect(remote.checks).toEqual(['anon-1']);           // repeated once the first finished
    expect(remote.pushed).toEqual([[5]]);
    await act(async () => { jest.advanceTimersByTime(60000); });
    await settle();
    expect(remote.checks).toEqual(['anon-1']);
    expect(remote.pulls).toEqual(['anon-1']);
  });

  test('opening the app again or coming back to it asks once and reads nothing', async () => {
    const remote = fakeCartRemote({ 'anon-1': { '3': item(3, { updatedAt: 4 }) } });
    const store = memoryStore();
    const first = await renderHook(all, { wrapper: syncWrapper(fakeAuthService(), remote, store) });
    await settle();
    await act(async () => { jest.advanceTimersByTime(500); });
    await first.unmount();
    expect(remote.pulls).toEqual(['anon-1']);
    const { result } = await renderHook(all, { wrapper: syncWrapper(fakeAuthService(), remote, store) });
    await settle();
    await act(async () => app.emit('active'));
    await settle();
    expect(result.current.cart.has(3)).toBe(true);
    expect(remote.checks).toEqual(['anon-1', 'anon-1']);
    expect(remote.pulls).toEqual(['anon-1']);
  });

  test('signing out forgets what was known of the account', async () => {
    const store = memoryStore();
    const auth = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
    const { result } = await renderHook(all, { wrapper: syncWrapper(auth, fakeCartRemote({ 'user-2': { '9': item(9, { updatedAt: 3 }) } }), store) });
    await settle();
    await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
    await settle();
    expect(await store.getItem('cart:known:v1')).toContain('user-2');
    await act(async () => { await result.current.auth.signOut(); });
    await settle();
    expect((await store.getItem('cart:known:v1')) ?? '').not.toContain('user-2');
  });

  test('signing in to another account merges the local cart with that account', async () => {
    const auth = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
    const remote = fakeCartRemote({ 'user-2': { '9': item(9, { updatedAt: 3 }) } });
    const { result } = await renderHook(all, { wrapper: syncWrapper(auth, remote, storedCart({ 1: item(1, { updatedAt: 1 }) })) });
    await settle();
    await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
    await settle();
    expect(remote.pulls).toEqual(['anon-1', 'user-2']);
    expect(result.current.cart.items.map((i) => i.appid).sort()).toEqual([1, 9]);
    expect(Object.keys(remote.data['user-2']).sort()).toEqual(['1', '9']);
  });

  test('signing out of a registered account empties the cart and gives nothing to the next session', async () => {
    const auth = fakeAuthService({ existing: { 'a@b.co': 'secret1', 'c@d.co': 'secret2' } });
    const remote = fakeCartRemote({ 'user-2': { '9': item(9, { updatedAt: 3 }) } });
    const store = storedCart({ 1: item(1, { updatedAt: 1 }) });
    const { result } = await renderHook(all, { wrapper: syncWrapper(auth, remote, store) });
    await settle();
    await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
    await settle();
    expect(result.current.cart.items.map((i) => i.appid).sort()).toEqual([1, 9]);

    await act(async () => { await result.current.auth.signOut(); });
    await settle();
    expect(result.current.auth.status === 'ready' && result.current.auth.user.uid).toBe('anon-3');
    expect(result.current.cart.items).toEqual([]);
    expect(await store.getItem('cart:v1')).toBe('{}');
    expect(remote.pulls).toEqual(['anon-1', 'user-2', 'anon-3']);
    expect(remote.data['anon-3']).toBeUndefined();

    // Another account signed in later on this device does not receive the previous account's items.
    await act(async () => { await result.current.auth.signIn('c@d.co', 'secret2'); });
    await settle();
    expect(result.current.cart.items).toEqual([]);
    expect(remote.data['user-4']).toBeUndefined();
    expect(Object.keys(remote.data['user-2']).sort()).toEqual(['1', '9']);
  });

  const signedIn = async (remote: Remote) => {
    const auth = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
    const hook = await renderHook(all, { wrapper: syncWrapper(auth, remote) });
    await settle();
    await act(async () => { await hook.result.current.auth.signIn('a@b.co', 'secret1'); });
    await settle();
    return hook.result;
  };
  const uidOf = (r: { current: ReturnType<typeof all> }) => (r.current.auth.status === 'ready' ? r.current.auth.user.uid : null);

  test('signing out right after a change saves it in the account first', async () => {
    const remote = fakeCartRemote();
    const result = await signedIn(remote);
    await act(async () => { result.current.cart.add(game({ appid: 77 }), undefined, 'EUR'); });
    await act(async () => { await result.current.auth.signOut(); });
    await settle();
    expect(remote.data['user-2']['77']).toMatchObject({ appid: 77, deleted: false });
    expect(uidOf(result)).toBe('anon-3');
    expect(result.current.cart.items).toEqual([]);
  });

  test('a change made while the cart is being saved is saved too', async () => {
    const remote = fakeCartRemote();
    const result = await signedIn(remote);
    await act(async () => { result.current.cart.add(game({ appid: 77 }), undefined, 'EUR'); });
    const release = remote.pause();
    let out!: Promise<void>;
    await act(async () => { out = result.current.auth.signOut(); });
    await act(async () => { result.current.cart.add(game({ appid: 78 }), undefined, 'EUR'); });
    await act(async () => { release(); await out; });
    expect(Object.keys(remote.data['user-2']).sort()).toEqual(['77', '78']);
  });

  test('when the change cannot be saved the session stays open, and can still be closed on purpose', async () => {
    const { PendingChangesError } = require('../src/auth/AuthProvider') as typeof import('../src/auth/AuthProvider');
    const remote = fakeCartRemote();
    const result = await signedIn(remote);
    await act(async () => { result.current.cart.add(game({ appid: 77 }), undefined, 'EUR'); });
    remote.fail = true;
    await act(async () => { await expect(result.current.auth.signOut()).rejects.toBeInstanceOf(PendingChangesError); });
    expect(uidOf(result)).toBe('user-2');
    expect(result.current.cart.has(77)).toBe(true);
    await act(async () => { await result.current.auth.signOut({ force: true }); });
    await settle();
    expect(uidOf(result)).toBe('anon-3');
  });

  test('signing out never waits more than 5 seconds', async () => {
    const remote = fakeCartRemote();
    const result = await signedIn(remote);
    await act(async () => { result.current.cart.add(game({ appid: 77 }), undefined, 'EUR'); });
    remote.hang = true;
    const failed = jest.fn();
    await act(async () => { result.current.auth.signOut().catch(failed); });
    await act(async () => { jest.advanceTimersByTime(4900); });
    expect(failed).not.toHaveBeenCalled();
    await act(async () => { jest.advanceTimersByTime(200); });
    await settle();
    expect(failed).toHaveBeenCalledTimes(1);
    expect(uidOf(result)).toBe('user-2');
  });

  test('signing out of a registered account before the stored cart loads also empties it', async () => {
    const auth = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
    const remote = fakeCartRemote();
    const inner = storedCart({ 1: item(1, { updatedAt: 1 }) });
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const store: KeyValueStore = { ...inner, getItem: async (k) => { await gate; return inner.getItem(k); } };
    const { result } = await renderHook(all, { wrapper: syncWrapper(auth, remote, store) });
    await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
    await act(async () => { result.current.cart.add(game({ appid: 5 }), undefined, 'EUR'); });
    await act(async () => { await result.current.auth.signOut(); });
    await act(async () => { release(); });
    await settle();
    expect(result.current.auth.status === 'ready' && result.current.auth.user.uid).toBe('anon-3');
    expect(result.current.cart.items).toEqual([]);
    await act(async () => { jest.advanceTimersByTime(500); });
    expect(await inner.getItem('cart:v1')).toBe('{}');
    expect(remote.data['anon-3']).toBeUndefined();
  });

  test('registering the anonymous session keeps its cart', async () => {
    const auth = fakeAuthService();
    const remote = fakeCartRemote();
    const store = storedCart({ 1: item(1, { updatedAt: 1 }) });
    const { result } = await renderHook(all, { wrapper: syncWrapper(auth, remote, store) });
    await settle();
    await act(async () => { await result.current.auth.register('a@b.co', 'secret1'); });
    await settle();
    expect(result.current.auth.status === 'ready' && result.current.auth.user).toMatchObject({ uid: 'anon-1', anonymous: false });
    expect(result.current.cart.items.map((i) => i.appid)).toEqual([1]);
    await act(async () => { jest.advanceTimersByTime(500); });
    expect(Object.keys(JSON.parse((await store.getItem('cart:v1')) ?? '{}'))).toEqual(['1']);
    expect(Object.keys(remote.data['anon-1'])).toEqual(['1']);
  });

  test('a sync started for a previous uid is discarded and nothing is pushed to it', async () => {
    const auth = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
    const remote = fakeCartRemote({ 'anon-1': { '4': item(4, { updatedAt: 2 }) } });
    const release = remote.pause();
    const { result } = await renderHook(all, { wrapper: syncWrapper(auth, remote, storedCart({ 1: item(1, { updatedAt: 1 }) })) });
    await settle();
    await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
    await act(async () => { release(); });
    await settle();
    expect(remote.pulls).toEqual(['anon-1', 'user-2']);
    expect(result.current.cart.has(4)).toBe(false);
    expect(Object.keys(remote.data['anon-1'])).toEqual(['4']);
    expect(Object.keys(remote.data['user-2'])).toEqual(['1']);
  });

  test('with auth offline nothing syncs and the cart still works', async () => {
    const remote = fakeCartRemote();
    const { result } = await renderHook(all, { wrapper: syncWrapper(fakeAuthService({ failAnonymous: 'network' }), remote) });
    await settle();
    await act(async () => { result.current.cart.add(game({ appid: 5 }), undefined, 'EUR'); });
    await act(async () => { jest.advanceTimersByTime(5000); });
    await act(async () => app.emit('active'));
    await settle();
    expect(result.current.auth.status).toBe('offline');
    expect(result.current.cart.has(5)).toBe(true);
    expect(remote.pulls).toEqual([]);
  });
});
