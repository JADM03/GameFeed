import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth } from '../src/auth/AuthProvider';
import type { KeyValueStore } from '../src/data/catalogClient';
import { ProfileProvider, useProfile } from '../src/feed/ProfileProvider';
import { applySignal, emptyProfile } from '../src/feed/profile';
import { fakeAppState, fakeAuthService, memoryStore } from './helpers';

let app: ReturnType<typeof fakeAppState>;
beforeEach(() => { jest.useFakeTimers(); app = fakeAppState(); });
afterEach(() => { app.restore(); jest.useRealTimers(); });

const wrapperFor = (store: KeyValueStore) => ({ children }: { children: ReactNode }) => <ProfileProvider store={store}>{children}</ProfileProvider>;

test('loads the stored profile, keeps signals recorded before it loaded and saves with a 1 s debounce', async () => {
  const stored = applySignal(emptyProfile(), 'complete', ['RPG']);
  const store = memoryStore({ 'profile:v1': JSON.stringify(stored) });
  const setItem = jest.spyOn(store, 'setItem');
  const { result } = await renderHook(() => useProfile(), { wrapper: wrapperFor(store) });

  await act(async () => { result.current.record('skip', ['Action']); });
  await act(async () => { await Promise.resolve(); });
  expect(result.current.profile.weights).toEqual({ RPG: 1, Action: -0.5 });

  await act(async () => { result.current.markSeen(42); });
  await act(async () => { jest.advanceTimersByTime(900); });
  expect(setItem).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(JSON.parse(setItem.mock.calls[0][1])).toMatchObject({ weights: { RPG: 1, Action: -0.5 }, signalCount: 2, seen: [42] });
});

test('never saves before the stored profile has loaded, even on background', async () => {
  let resolveLoad: (v: string | null) => void = () => {};
  const setItem = jest.fn(async () => {});
  const store: KeyValueStore = {
    getItem: () => new Promise<string | null>((r) => { resolveLoad = r; }),
    setItem, removeItem: async () => {},
  };
  const { result } = await renderHook(() => useProfile(), { wrapper: wrapperFor(store) });
  await act(async () => { result.current.record('complete', ['RPG']); });
  await act(async () => { jest.advanceTimersByTime(5000); });
  await act(async () => app.emit('background'));
  expect(setItem).not.toHaveBeenCalled();

  await act(async () => { resolveLoad(JSON.stringify(applySignal(emptyProfile(), 'cart', ['Action']))); });
  await act(async () => { jest.advanceTimersByTime(1100); });
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(JSON.parse((setItem.mock.calls[0] as unknown as [string, string])[1]).weights).toEqual({ Action: 3, RPG: 1 });
});

test('a pending save is flushed immediately when the app leaves the foreground', async () => {
  const store = memoryStore();
  const setItem = jest.spyOn(store, 'setItem');
  const { result } = await renderHook(() => useProfile(), { wrapper: wrapperFor(store) });
  await act(async () => { await Promise.resolve(); });
  await act(async () => { jest.advanceTimersByTime(1100); });
  setItem.mockClear();

  await act(async () => { result.current.record('complete', ['RPG']); });
  await act(async () => app.emit('background'));
  expect(setItem).toHaveBeenCalledTimes(1);
  expect(JSON.parse(setItem.mock.calls[0][1]).weights).toEqual({ RPG: 1 });

  // Nothing left pending: the debounce timer was cleared and coming back does not save again.
  await act(async () => { app.emit('active'); jest.advanceTimersByTime(2000); });
  expect(setItem).toHaveBeenCalledTimes(1);
});

test('hide and record update the profile, also when called before it loaded', async () => {
  const stored = { ...applySignal(emptyProfile(), 'cart', ['RPG']), hidden: [1] };
  const store = memoryStore({ 'profile:v1': JSON.stringify(stored) });
  const { result } = await renderHook(() => useProfile(), { wrapper: wrapperFor(store) });
  await act(async () => {
    result.current.hide(2);
    result.current.record('notInterested', ['RPG']);
  });
  await act(async () => { await Promise.resolve(); });
  expect(result.current.profile.hidden).toEqual([1, 2]);
  expect(result.current.profile.weights).toEqual({ RPG: 1 });
  expect(result.current.profile.signalCount).toBe(2);
});

describe('asking for genres', () => {
  const mount = async (store: KeyValueStore) => {
    const { result } = await renderHook(() => useProfile(), { wrapper: wrapperFor(store) });
    await act(async () => { await Promise.resolve(); });
    return result;
  };
  test('only someone with nothing learned, seen or hidden is asked', async () => {
    expect((await mount(memoryStore())).current).toMatchObject({ loaded: true, askGenres: true });
    for (const over of [{ signalCount: 1 }, { seen: [4] }, { hidden: [4] }]) {
      const store = memoryStore({ 'profile:v1': JSON.stringify({ ...emptyProfile(), ...over }) });
      expect((await mount(store)).current).toMatchObject({ loaded: true, askGenres: false });
    }
  });
  test('the answer reaches the profile and is asked once', async () => {
    const store = memoryStore();
    const result = await mount(store);
    await act(async () => { result.current.chooseGenres(['RPG']); });
    expect(result.current.askGenres).toBe(false);
    expect(result.current.profile).toMatchObject({ weights: { RPG: 3 }, signalCount: 8 });
  });
  test('skipping changes nothing and is remembered', async () => {
    const store = memoryStore();
    const result = await mount(store);
    await act(async () => { result.current.chooseGenres([]); });
    expect(result.current.profile).toEqual(emptyProfile());
    expect((await mount(store)).current.askGenres).toBe(false);
  });
});

test('deleting the account starts over: no tastes, and the genres are asked again', async () => {
  const stored = applySignal(emptyProfile(), 'complete', ['RPG']);
  const store = memoryStore({ 'profile:v1': JSON.stringify(stored), 'genres:v1': '1' });
  const svc = fakeAuthService({ existing: { 'a@b.co': 'secret1' } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider service={svc} store={memoryStore()} eraser={{ erase: async () => {} }}>
      <ProfileProvider store={store}>{children}</ProfileProvider>
    </AuthProvider>
  );
  const { result } = await renderHook(() => ({ auth: useAuth(), profile: useProfile() }), { wrapper });
  await act(async () => { await result.current.auth.signIn('a@b.co', 'secret1'); });
  expect(result.current.profile.askGenres).toBe(false);
  await act(async () => { await result.current.auth.deleteAccount('secret1'); });
  expect(result.current.profile.profile).toEqual(emptyProfile());
  expect(result.current.profile.askGenres).toBe(true);
  expect(await store.getItem('genres:v1')).toBeNull();
});
