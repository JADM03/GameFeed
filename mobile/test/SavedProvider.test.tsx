import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import type { KeyValueStore } from '../src/data/catalogClient';
import { ProfileProvider, useProfile } from '../src/feed/ProfileProvider';
import { SavedProvider, useSaved } from '../src/saved/SavedProvider';
import { fakeAppState, fakeSavedRemote, game, memoryStore, savedGame } from './helpers';

const { AuthProvider, useAuth } = require('../src/auth/AuthProvider') as typeof import('../src/auth/AuthProvider');
const { fakeAuthService } = require('./helpers') as typeof import('./helpers');

let app: ReturnType<typeof fakeAppState>;
beforeEach(() => { jest.useFakeTimers(); app = fakeAppState(); });
afterEach(() => { app.restore(); jest.useRealTimers(); });

let seq = 0;
const newId = () => `id${++seq}`;
const wrapperFor = (store: KeyValueStore) =>
  ({ children }: { children: ReactNode }) => (
    <ProfileProvider store={memoryStore()}><SavedProvider store={store} now={() => 7} newId={newId}>{children}</SavedProvider></ProfileProvider>
  );
const both = () => ({ saved: useSaved(), profile: useProfile() });
const settle = () => act(async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); });

test("toggle saves, records a 'save' signal and persists; undo restores it", async () => {
  const store = memoryStore();
  const { result } = await renderHook(both, { wrapper: wrapperFor(store) });
  const g = game({ appid: 5, genres: ['RPG'] });
  let first!: ReturnType<typeof result.current.saved.toggle>;
  await act(async () => { first = result.current.saved.toggle(g); });
  expect(first.saved).toBe(true);
  expect(result.current.saved.isSaved(5)).toBe(true);
  expect(result.current.profile.profile.weights).toEqual({ RPG: 3 });
  await act(async () => { jest.advanceTimersByTime(600); });
  expect(JSON.parse((await store.getItem('saved:v1')) as string).games['5']).toMatchObject({ appid: 5, deleted: false });

  let second!: ReturnType<typeof result.current.saved.toggle>;
  await act(async () => { second = result.current.saved.toggle(g); });
  expect(second.saved).toBe(false);
  expect(result.current.saved.isSaved(5)).toBe(false);
  expect(result.current.profile.profile.weights).toEqual({ RPG: 3 });
  await act(async () => { second.undo(); });
  expect(result.current.saved.isSaved(5)).toBe(true);
  expect(result.current.profile.profile.weights).toEqual({ RPG: 3 });
  await act(async () => { first.undo(); });
  expect(result.current.saved.isSaved(5)).toBe(false);
});

test('actions made before the stored state loads are replayed on top of it', async () => {
  let resolveLoad: (v: string | null) => void = () => {};
  const setItem = jest.fn(async () => {});
  const store: KeyValueStore = {
    getItem: () => new Promise<string | null>((r) => { resolveLoad = r; }),
    setItem, removeItem: async () => {},
  };
  const { result } = await renderHook(both, { wrapper: wrapperFor(store) });
  await act(async () => { result.current.saved.toggle(game({ appid: 2, genres: ['RPG'] })); });
  await act(async () => { result.current.saved.toggle(game({ appid: 1, genres: ['Indie'] })); });
  await act(async () => { jest.advanceTimersByTime(5000); });
  await act(async () => app.emit('background'));
  expect(setItem).not.toHaveBeenCalled();
  const stored = { games: { 1: savedGame(1, { savedAt: 1 }) }, folders: {} };
  await act(async () => { resolveLoad(JSON.stringify(stored)); });
  // game 1 was stored, so the queued toggle removes it and records no signal; game 2 is new.
  expect(result.current.saved.isSaved(1)).toBe(false);
  expect(result.current.saved.isSaved(2)).toBe(true);
  expect(result.current.profile.profile.weights).toEqual({ RPG: 3 });
});

describe('sync with the remote', () => {
  type Auth = ReturnType<typeof fakeAuthService>;
  const syncWrapper = (auth: Auth, remote: ReturnType<typeof fakeSavedRemote>, store: KeyValueStore = memoryStore()) =>
    ({ children }: { children: ReactNode }) => (
      <AuthProvider service={auth}>
        <ProfileProvider store={memoryStore()}>
          <SavedProvider store={store} remote={remote} now={() => 7} newId={newId}>{children}</SavedProvider>
        </ProfileProvider>
      </AuthProvider>
    );
  const all = () => ({ saved: useSaved(), profile: useProfile(), auth: useAuth() });
  const storedSaved = (s: unknown) => memoryStore({ 'saved:v1': JSON.stringify(s) });
  const folder = (id: string, name: string, updatedAt = 1) => ({ id, name, system: false, createdAt: 1, updatedAt, deleted: false });

  test('signing out right after saving a game keeps it in the account; with nothing new it reads nothing', async () => {
    const auth = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
    const remote = fakeSavedRemote();
    const { result } = await renderHook(all, { wrapper: syncWrapper(auth, remote) });
    await settle();
    await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
    await settle();
    await act(async () => { result.current.saved.save(game({ appid: 77 })); });
    await act(async () => { await result.current.auth.signOut(); });
    await settle();
    expect(remote.data['user-2'].games['77']).toMatchObject({ appid: 77, deleted: false });

    await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
    await settle();
    const pulls = remote.pulls.length;
    await act(async () => { await result.current.auth.signOut(); });
    expect(remote.pulls.slice(pulls).filter((u) => u === 'user-2')).toEqual([]);
  });

  test('syncs when a session is ready and merges remote folders', async () => {
    const remote = fakeSavedRemote({
      'anon-1': { games: { 3: savedGame(3, { updatedAt: 7, folders: ['fa'] }) }, folders: { fa: folder('fa', 'RPGs') } },
    });
    const store = storedSaved({ games: { 1: savedGame(1, { updatedAt: 10 }) }, folders: {} });
    const { result } = await renderHook(all, { wrapper: syncWrapper(fakeAuthService(), remote, store) });
    await settle();
    expect(remote.pulls).toEqual(['anon-1']);
    expect(result.current.saved.isSaved(1)).toBe(true);
    expect(result.current.saved.isSaved(3)).toBe(true);
    expect(result.current.saved.state.folders.fa.name).toBe('RPGs');
    expect(remote.pushed).toEqual([{ games: [1], folders: [] }]);
    expect(result.current.profile.profile.weights).toEqual({});
  });

  test('a change during a sync is kept and synced afterwards', async () => {
    const remote = fakeSavedRemote();
    const { result } = await renderHook(all, { wrapper: syncWrapper(fakeAuthService(), remote) });
    await settle();
    await act(async () => { result.current.saved.save(game({ appid: 5 })); });
    await act(async () => { jest.advanceTimersByTime(2000); });
    await settle();
    expect(remote.pulls).toEqual(['anon-1']);
    expect(remote.data['anon-1'].games['5']).toMatchObject({ appid: 5, deleted: false });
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
    const remote = fakeSavedRemote({}, { fail: true });
    const net = netSource();
    const inner = syncWrapper(fakeAuthService(), remote);
    const wrapper = ({ children }: { children: ReactNode }) => <net.NetworkProvider source={net.source}>{inner({ children })}</net.NetworkProvider>;
    const { result } = await renderHook(all, { wrapper });
    await settle();
    await act(async () => { result.current.saved.save(game({ appid: 5 })); });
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
    expect(remote.data['anon-1'].games['5']).toMatchObject({ appid: 5, deleted: false });
  });

  test('a folder changed on another device reads the folders and not the games', async () => {
    const remote = fakeSavedRemote({ 'anon-1': { games: { 3: savedGame(3, { updatedAt: 7 }) }, folders: { fa: folder('fa', 'RPGs') } } });
    const { result } = await renderHook(all, { wrapper: syncWrapper(fakeAuthService(), remote) });
    await settle();
    remote.data['anon-1'].folders = { fa: folder('fa', 'Role', 9) };
    await act(async () => { result.current.saved.save(game({ appid: 5 })); });
    await act(async () => { jest.advanceTimersByTime(2000); });
    await settle();
    expect(result.current.saved.state.folders.fa.name).toBe('Role');
    expect(remote.folderPulls).toEqual(['anon-1', 'anon-1']);
    expect(remote.pulls).toEqual(['anon-1']);
    expect(remote.pushed).toEqual([{ games: [5], folders: [] }]);
  });

  test('signing out of a registered account empties saved games on this device', async () => {
    const auth = fakeAuthService({ existing: { 'a@b.co': 'secret1', 'c@d.co': 'secret2' } });
    const remote = fakeSavedRemote({ 'user-2': { games: { 9: savedGame(9, { updatedAt: 3 }) }, folders: {} } });
    const store = storedSaved({ games: { 1: savedGame(1, { updatedAt: 1 }) }, folders: {} });
    const { result } = await renderHook(all, { wrapper: syncWrapper(auth, remote, store) });
    await settle();
    await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
    await settle();
    expect(result.current.saved.isSaved(1) && result.current.saved.isSaved(9)).toBe(true);

    await act(async () => { await result.current.auth.signOut(); });
    await settle();
    expect(result.current.saved.state).toEqual({ games: {}, folders: {} });
    expect(JSON.parse((await store.getItem('saved:v1')) as string)).toEqual({ games: {}, folders: {} });
    expect(remote.data['anon-3']).toBeUndefined();

    await act(async () => { await result.current.auth.signIn('c@d.co', 'secret2'); });
    await settle();
    expect(result.current.saved.state.games).toEqual({});
    expect(remote.data['user-4']).toBeUndefined();
  });

  test('going from anonymous to registered keeps local saved games and merges them', async () => {
    const auth = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
    const remote = fakeSavedRemote({ 'user-2': { games: { 9: savedGame(9, { updatedAt: 3 }) }, folders: {} } });
    const store = storedSaved({ games: { 1: savedGame(1, { updatedAt: 1 }) }, folders: {} });
    const { result } = await renderHook(all, { wrapper: syncWrapper(auth, remote, store) });
    await settle();
    await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
    await settle();
    expect(remote.pulls).toEqual(['anon-1', 'user-2']);
    expect(result.current.saved.isSaved(1)).toBe(true);
    expect(result.current.saved.isSaved(9)).toBe(true);
    expect(Object.keys(remote.data['user-2'].games).sort()).toEqual(['1', '9']);
  });

  test('a sync started for a previous uid is discarded', async () => {
    const auth = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
    const remote = fakeSavedRemote({ 'anon-1': { games: { 4: savedGame(4, { updatedAt: 2 }) }, folders: {} } });
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const pull = remote.pullGames;
    remote.pullGames = async (uid) => { const s = await pull(uid); if (uid === 'anon-1') await gate; return s; };
    const { result } = await renderHook(all, { wrapper: syncWrapper(auth, remote, storedSaved({ games: { 1: savedGame(1, { updatedAt: 1 }) }, folders: {} })) });
    await settle();
    await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
    await act(async () => { release(); });
    await settle();
    expect(result.current.saved.isSaved(4)).toBe(false);
    expect(Object.keys(remote.data['anon-1'].games)).toEqual(['4']);
  });
});

test('saveInterested creates the system folder once and puts the game in all and interested', async () => {
  const { result } = await renderHook(both, { wrapper: wrapperFor(memoryStore()) });
  await act(async () => { result.current.saved.saveInterested(game({ appid: 5, genres: ['RPG'] })); });
  await act(async () => { result.current.saved.saveInterested(game({ appid: 6 })); });
  const { state } = result.current.saved;
  expect(Object.keys(state.folders)).toEqual(['interested']);
  expect(state.folders.interested).toMatchObject({ system: true, name: '', deleted: false });
  expect(state.games['5'].folders).toEqual(['interested']);
  expect(state.games['6'].folders).toEqual(['interested']);
  expect(result.current.profile.profile.weights).toEqual({});
});

test('createFolder normalizes, reuses an existing name and never returns the system id', async () => {
  const { result } = await renderHook(both, { wrapper: wrapperFor(memoryStore()) });
  expect(result.current.saved.createFolder('   ')).toBeNull();
  let id: string | null = null;
  await act(async () => { id = result.current.saved.createFolder('  RPGs '); });
  expect(id).not.toBeNull();
  expect(result.current.saved.state.folders[id!].name).toBe('RPGs');
  let again: string | null = null;
  await act(async () => { again = result.current.saved.createFolder('rpgs'); });
  expect(again).toBe(id);
  expect(Object.keys(result.current.saved.state.folders)).toHaveLength(1);
});

test('unsaveInterested keeps a game that is in another folder', async () => {
  const { result } = await renderHook(both, { wrapper: wrapperFor(memoryStore()) });
  const g = game({ appid: 5 });
  let folder: string | null = null;
  await act(async () => { folder = result.current.saved.createFolder('Zelda'); result.current.saved.saveInterested(g); });
  await act(async () => { result.current.saved.setFolders(5, ['interested', folder!]); });
  await act(async () => { result.current.saved.unsaveInterested(5); });
  expect(result.current.saved.isSaved(5)).toBe(true);
  expect(result.current.saved.state.games['5'].folders).toEqual([folder]);
});

test('unsaveInterested unsaves a game only in interested', async () => {
  const { result } = await renderHook(both, { wrapper: wrapperFor(memoryStore()) });
  await act(async () => { result.current.saved.saveInterested(game({ appid: 5 })); });
  await act(async () => { result.current.saved.unsaveInterested(5); });
  expect(result.current.saved.isSaved(5)).toBe(false);
});
