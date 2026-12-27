import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import type { KeyValueStore } from '../src/data/catalogClient';
import { en as copy } from '../src/i18n/strings';
import { targetKey, type CommentReport } from '../src/social/reports';
import { ReportsProvider, useReports } from '../src/social/ReportsProvider';
import type { ReportsRemote } from '../src/social/reportsRemote';
import { memoryStore } from './helpers';

const mockPush = jest.fn();
const mockShow = jest.fn();
let mockSession: { uid: string; anonymous: boolean; verified: boolean } | null;
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../src/components/Toast', () => ({ useToast: () => ({ show: mockShow }) }));
const mockDeleted: Array<(uid: string) => void> = [];
jest.mock('../src/auth/AuthProvider', () => ({
  useReadySession: () => mockSession, useAccountDeleted: (task: (uid: string) => void) => { mockDeleted.push(task); },
}));
jest.mock('../src/settings/SettingsProvider', () => ({ useCopy: () => jest.requireActual('../src/i18n/strings').en }));

const target: CommentReport = { kind: 'comment', appid: 7, cid: 'A_1', rid: '', author: 'A', username: 'ana', text: 'hi' };
const remoteWith = (over: Partial<ReportsRemote> = {}): jest.Mocked<ReportsRemote> => ({
  report: jest.fn(async () => {}), isModerator: jest.fn(async () => false), list: jest.fn(async () => []), resolve: jest.fn(async () => {}), ...over,
}) as jest.Mocked<ReportsRemote>;
const settle = () => act(async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); });

async function mount(remote: ReportsRemote, store: KeyValueStore = memoryStore()) {
  const wrapper = ({ children }: { children: ReactNode }) => <ReportsProvider remote={remote} store={store}>{children}</ReportsProvider>;
  const hook = await renderHook(() => useReports(), { wrapper });
  await settle();
  return hook;
}

beforeEach(() => { jest.clearAllMocks(); mockSession = { uid: 'me', anonymous: false, verified: true }; });

test('what you report is hidden for you, also the next time the app opens', async () => {
  const store = memoryStore();
  const remote = remoteWith();
  const { result } = await mount(remote, store);
  expect(result.current.hidden(targetKey(target))).toBe(false);
  let ok = false;
  await act(async () => { ok = await result.current.report(target, 'spam'); });
  expect(ok).toBe(true);
  expect(remote.report).toHaveBeenCalledWith('me', target, 'spam');
  expect(result.current.hidden(targetKey(target))).toBe(true);
  expect((await mount(remote, store)).result.current.hidden(targetKey(target))).toBe(true);
});

test('deleting the account forgets what it reported on this device', async () => {
  const store = memoryStore();
  const { result } = await mount(remoteWith(), store);
  await act(async () => { await result.current.report(target, 'spam'); });
  await act(async () => { mockDeleted.at(-1)!('me'); });
  expect(result.current.hidden(targetKey(target))).toBe(false);
  expect(await store.getItem('reported:v1')).toBeNull();
});

test('a report that fails hides nothing', async () => {
  const { result } = await mount(remoteWith({ report: jest.fn(async () => { throw new Error('offline'); }) }));
  let ok = true;
  await act(async () => { ok = await result.current.report(target, 'spam'); });
  expect(ok).toBe(false);
  expect(result.current.hidden(targetKey(target))).toBe(false);
});

test.each([
  [null, copy.reportNeedsAccount],
  [{ uid: 'x', anonymous: true, verified: false }, copy.reportNeedsAccount],
  [{ uid: 'x', anonymous: false, verified: false }, copy.reportNeedsVerify],
])('without a verified account it says why and offers Settings (%#)', async (session, text) => {
  mockSession = session;
  const { result } = await mount(remoteWith());
  const leave = jest.fn();
  expect(result.current.canReport(leave)).toBe(false);
  expect(mockShow).toHaveBeenCalledWith(text, expect.objectContaining({ label: copy.settings }));
  mockShow.mock.calls[0][1].onPress();
  expect(leave).toHaveBeenCalled();
  expect(mockPush).toHaveBeenCalledWith('/settings');
});

test('moderator is asked once, only with an account, and forgotten when the session changes', async () => {
  const remote = remoteWith({ isModerator: jest.fn(async (uid: string) => uid === 'me') });
  const hook = await mount(remote);
  expect(hook.result.current.moderator).toBe(false);
  expect(remote.isModerator).not.toHaveBeenCalled();
  await act(async () => { hook.result.current.checkModerator(); });
  await act(async () => { hook.result.current.checkModerator(); });
  expect(hook.result.current.moderator).toBe(true);
  expect(remote.isModerator).toHaveBeenCalledTimes(1);
  mockSession = { uid: 'other', anonymous: true, verified: false };
  await hook.rerender(undefined);
  await act(async () => { hook.result.current.checkModerator(); });
  expect(hook.result.current.moderator).toBe(false);
  expect(remote.isModerator).toHaveBeenCalledTimes(1);
});
