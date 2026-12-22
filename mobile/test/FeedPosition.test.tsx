import { act } from '@testing-library/react-native';
import type { ComponentProps } from 'react';
import type { FeedList } from '../src/components/FeedList';
import { FeedView } from '../src/components/FeedView';
import { MuteProvider } from '../src/feed/MuteProvider';
import { useProfile } from '../src/feed/ProfileProvider';
import { catalog, prices } from './fixtures';
import { renderWithSettings as render } from './helpers';

let mockList!: ComponentProps<typeof FeedList>;
jest.mock('../src/components/FeedList', () => ({ FeedList: (p: ComponentProps<typeof FeedList>) => { mockList = p; return null; } }));
jest.mock('expo-router', () => ({ useIsFocused: () => true, useRouter: () => ({ push: jest.fn() }) }));

const data = { catalog: { version: 1 as const, generatedAt: '2026-12-10T00:00:00Z', games: catalog }, prices, region: 'us' as const, fromCache: false };
let profileApi!: ReturnType<typeof useProfile>;
function Probe() { profileApi = useProfile(); return null; }
const current = () => mockList.items[mockList.active].appid;
const ids = () => mockList.items.map((i) => i.appid);

const show = () => render(<MuteProvider><Probe /><FeedView data={data} filter={{ kind: 'all' }} focused emptyMessage="empty" /></MuteProvider>);

test('hiding a game already passed keeps the one on screen, and its view keeps being measured', async () => {
  await show();
  await act(async () => { mockList.onActiveChange(1); });
  const before = current();
  await act(async () => { profileApi.hide(ids()[0]); });
  expect(current()).toBe(before);
  expect(mockList.tracker.currentAppid).toBe(before);
});

test('hiding the game on screen from another tab does not change it', async () => {
  await show();
  await act(async () => { mockList.onActiveChange(1); });
  const before = current();
  await act(async () => { profileApi.hide(before); });
  expect(current()).toBe(before);
});

test('hiding a game ahead takes it out, for good', async () => {
  await show();
  const [, , ahead] = ids();
  await act(async () => { profileApi.hide(ahead); });
  expect(ids()).not.toContain(ahead);
  await act(async () => { mockList.onActiveChange(2); });
  expect(ids()).not.toContain(ahead);
});
