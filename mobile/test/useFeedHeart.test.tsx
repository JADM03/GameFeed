import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { useFeedHeart } from '../src/feed/useFeedHeart';
import { ProfileProvider, useProfile } from '../src/feed/ProfileProvider';
import { SavedProvider, useSaved } from '../src/saved/SavedProvider';
import { LikesProvider, useLikes } from '../src/social/LikesProvider';
import type { LikesRemote } from '../src/social/likesRemote';
import { fingerprintOf } from '../src/sync/fingerprint';
import { game, memoryStore } from './helpers';

const mockShow = jest.fn();
let mockSession: { uid: string; anonymous: boolean; verified: boolean } | null;

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../src/components/Toast', () => ({ useToast: () => ({ show: mockShow }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useReadySession: () => mockSession, useBeforeSignOut: () => {}, useAccountDeleted: () => {} }));
jest.mock('../src/social/IdentityProvider', () => ({
  useIdentity: () => ({ status: 'ready', username: 'juan', requireUsername: jest.fn().mockResolvedValue('juan') }),
}));
jest.mock('../src/data/CatalogDataProvider', () => ({
  useCatalog: () => ({ status: 'ready', data: { catalog: { generatedAt: '2026-12-10T00:00:00Z' } } }),
}));
jest.mock('../src/settings/SettingsProvider', () => ({
  useCopy: () => jest.requireActual('../src/i18n/strings').en,
}));

const server: Record<string, Record<string, number>> = {};
const remote: LikesRemote = {
  async check(uid) { return fingerprintOf(server[uid] ?? {}); },
  async pull(uid) { return { ...(server[uid] ?? {}) }; },
  async like(uid, appid, now) { (server[uid] ??= {})[String(appid)] = now; },
  async unlike(uid, appid) { delete (server[uid] ??= {})[String(appid)]; },
};

const g = game({ appid: 5, genres: ['RPG'], likes: 10 });
const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });
const wrapper = ({ children }: { children: ReactNode }) => (
  <ProfileProvider store={memoryStore()}>
    <SavedProvider store={memoryStore()}>
      <LikesProvider remote={remote} store={memoryStore()}>{children}</LikesProvider>
    </SavedProvider>
  </ProfileProvider>
);

async function mount(discover: boolean) {
  const hook = await renderHook(
    () => ({ heart: useFeedHeart(g, discover), likes: useLikes(), saved: useSaved(), profile: useProfile() }),
    { wrapper },
  );
  await settle();
  return hook;
}
const interestedOf = (r: { current: { saved: ReturnType<typeof useSaved> } }) => {
  const s = r.current.saved.state.games['5'];
  return !!s && !s.deleted && s.folders.includes('interested');
};

beforeEach(() => {
  jest.clearAllMocks();
  for (const k of Object.keys(server)) delete server[k];
  mockSession = { uid: 'u1', anonymous: false, verified: true };
});

test('for you: toggle likes and unlikes', async () => {
  const { result } = await mount(false);
  expect(result.current.heart.filled).toBe(false);
  await act(async () => { result.current.heart.toggle(); });
  expect(result.current.heart.filled).toBe(true);
  expect(result.current.likes.isLiked(5)).toBe(true);
  await act(async () => { result.current.heart.toggle(); });
  expect(result.current.heart.filled).toBe(false);
});

test('for you: add never removes a like', async () => {
  const { result } = await mount(false);
  await act(async () => { result.current.heart.add(); });
  expect(result.current.heart.filled).toBe(true);
  await act(async () => { result.current.heart.add(); });
  expect(result.current.heart.filled).toBe(true);
  expect(result.current.likes.isLiked(5)).toBe(true);
});

test('discover: toggle on an empty heart likes and saves to interested', async () => {
  const { result } = await mount(true);
  await act(async () => { result.current.heart.toggle(); });
  expect(result.current.likes.isLiked(5)).toBe(true);
  expect(interestedOf(result)).toBe(true);
  expect(result.current.heart.filled).toBe(true);
  expect(mockShow).toHaveBeenCalledWith('Saved to Interested');
});

test('discover: toggle on a filled heart removes both', async () => {
  const { result } = await mount(true);
  await act(async () => { result.current.heart.toggle(); });
  await act(async () => { result.current.heart.toggle(); });
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(interestedOf(result)).toBe(false);
  expect(result.current.heart.filled).toBe(false);
});

test('discover: add on a liked game also marks interested and keeps the like', async () => {
  const { result } = await mount(true);
  await act(async () => { result.current.likes.toggle(g); });
  await act(async () => { result.current.heart.add(); });
  expect(result.current.likes.isLiked(5)).toBe(true);
  expect(interestedOf(result)).toBe(true);
});

test('discover: an interested game without a like shows filled', async () => {
  const { result } = await mount(true);
  await act(async () => { result.current.saved.saveInterested(g); });
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(result.current.heart.filled).toBe(true);
});

test('discover: unliking elsewhere keeps interested', async () => {
  const { result } = await mount(true);
  await act(async () => { result.current.heart.toggle(); });
  await act(async () => { result.current.likes.toggle(g); });
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(result.current.heart.filled).toBe(true);
});

test('discover: an unverified account still gets interested but no like', async () => {
  mockSession = { uid: 'u1', anonymous: false, verified: false };
  const { result } = await mount(true);
  await act(async () => { result.current.heart.toggle(); });
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(interestedOf(result)).toBe(true);
  expect(mockShow).toHaveBeenLastCalledWith('Verify your email to like', expect.anything());
  expect(mockShow).not.toHaveBeenCalledWith('Saved to Interested');
});

test('discover: refilling the heart records the interested signal once', async () => {
  const { result } = await mount(true);
  for (let i = 0; i < 3; i += 1) await act(async () => { result.current.heart.toggle(); });
  expect(result.current.profile.profile.weights).toEqual({ RPG: 6 });
});

test('discover: two toggles in one act end consistent', async () => {
  const { result } = await mount(true);
  await act(async () => { result.current.heart.toggle(); result.current.heart.toggle(); });
  await settle();
  expect(result.current.likes.isLiked(5)).toBe(false);
  expect(interestedOf(result)).toBe(false);
});

test('discover: two adds in one act like and save once', async () => {
  const { result } = await mount(true);
  await act(async () => { result.current.heart.add(); result.current.heart.add(); });
  await settle();
  expect(result.current.likes.isLiked(5)).toBe(true);
  expect(interestedOf(result)).toBe(true);
  expect(mockShow.mock.calls.filter((c) => c[0] === 'Saved to Interested')).toHaveLength(1);
});
