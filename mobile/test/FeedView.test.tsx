import { act, fireEvent, screen } from '@testing-library/react-native';
import { FeedView } from '../src/components/FeedView';
import type { CatalogData } from '../src/data/catalogClient';
import { MuteProvider } from '../src/feed/MuteProvider';
import { useProfile } from '../src/feed/ProfileProvider';
import { catalog, prices } from './fixtures';
import { renderWithSettings as render } from './helpers';

jest.mock('../src/steam/storeApi', () => ({ ...jest.requireActual('../src/steam/storeApi'), fetchLiveGame: jest.fn().mockResolvedValue({ kind: 'failed' }) }));
jest.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: jest.fn() }),
}));

const data: CatalogData = { catalog: { version: 1, generatedAt: '2026-12-10T00:00:00Z', games: catalog }, prices, region: 'us', fromCache: false };
let profileApi!: ReturnType<typeof useProfile>;
function Probe() { profileApi = useProfile(); return null; }

/** The page next to the one on screen is rendered but hidden from screen readers. */
const ALL = { includeHiddenElements: true };

test('a game hidden elsewhere (Discover) disappears from the rendered feed without rebuilding it', async () => {
  await render(<MuteProvider><Probe /><FeedView data={data} filter={{ kind: 'all' }} focused emptyMessage="empty" /></MuteProvider>);
  await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  const shown = catalog.filter((g) => screen.queryByText(g.name, ALL) !== null);
  expect(shown.length).toBeGreaterThan(1);
  await act(async () => { shown.forEach((g) => profileApi.hide(g.appid)); });
  // Only the one on screen stays.
  expect(shown.filter((g) => screen.queryByText(g.name, ALL) !== null)).toHaveLength(1);
});

test('a game hidden elsewhere leaves the list in discover too (only the one on screen stays)', async () => {
  await render(<MuteProvider><Probe /><FeedView source="discover" data={data} filter={{ kind: 'all' }} focused emptyMessage="empty" /></MuteProvider>);
  await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  const shown = catalog.filter((g) => screen.queryByText(g.name, ALL) !== null);
  expect(shown.length).toBeGreaterThan(1);
  await act(async () => { shown.forEach((g) => profileApi.hide(g.appid)); });
  expect(shown.filter((g) => screen.queryByText(g.name, ALL) !== null)).toHaveLength(1);
});

test('discover leaves the empty state when new data arrives after the list ran out', async () => {
  const one: CatalogData = { ...data, catalog: { ...data.catalog, games: [catalog[0]] } };
  const view = await render(<MuteProvider><FeedView source="discover" data={one} filter={{ kind: 'all' }} focused emptyMessage="empty" /></MuteProvider>);
  await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  await fireEvent.press(screen.getByRole('button', { name: 'Not interested' }));
  expect(screen.getByText('empty')).toBeTruthy();
  await view.rerender(<MuteProvider><FeedView source="discover" data={{ ...one }} filter={{ kind: 'all' }} focused emptyMessage="empty" /></MuteProvider>);
  expect(screen.queryByText('empty')).toBeNull();
});

test('a store stub hidden with not interested leaves the list like a catalog game', async () => {
  const stub = { kind: 'store' as const, appid: 9001, name: 'Store Stub', headerImage: 'h', tags: ['RPG'], tapped: true };
  const search = { leading: [catalog[0], stub], origins: [] };
  await render(<MuteProvider><Probe /><FeedView source="search" search={search} data={data} filter={{ kind: 'all' }} focused emptyMessage="empty" /></MuteProvider>);
  await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  expect(screen.getByText('Store Stub', ALL)).toBeTruthy();
  expect(screen.getByText(catalog[0].name)).toBeTruthy();
  await act(async () => { profileApi.hide(9001); });
  expect(screen.queryByText('Store Stub', ALL)).toBeNull();
  expect(screen.getByText(catalog[0].name)).toBeTruthy();
});
