import { act, fireEvent, screen, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { Platform } from 'react-native';
import { en as copy } from '../src/i18n/strings';
import { catalog, seeded } from './fixtures';
import { memoryStore } from './helpers';
import { renderApp } from './routerHarness';

let random: jest.SpyInstance;
beforeEach(() => { random = jest.spyOn(Math, 'random').mockImplementation(seeded(7)); });
afterEach(() => random.mockRestore());

const layout = { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } };
// The For you screen is hidden (not unmounted) while the category is on top, so queries must include hidden elements.
const all = { includeHiddenElements: true };
const names = (root: ReturnType<typeof within>) => root.queryAllByText(/^Game \d+$/, all).map((n) => n.props.children as string);

test('shows the category title and a back button', async () => {
  await renderApp('/category/sale');
  expect(await screen.findByText(copy.chips.sale)).toBeTruthy();
  expect(screen.getByRole('button', { name: copy.back })).toBeTruthy();
});

test('opens the popular category with its title', async () => {
  await renderApp('/category/popular');
  expect(await screen.findByText(copy.chips.popular)).toBeTruthy();
});

test('a genre shows its own name as the title', async () => {
  await renderApp('/category/genre:RPG');
  expect(await screen.findByText('RPG')).toBeTruthy();
});

test('back leaves the screen, or goes home when there is nothing to go back to', async () => {
  await renderApp('/category/new');
  await fireEvent.press(await screen.findByRole('button', { name: copy.back }));
  expect(screen).toHavePathname('/');
});

test('opening a genre records a \'filter\' signal once', async () => {
  const profileStore = memoryStore();
  const { unmount } = await renderApp('/category/genre:RPG', { profileStore });
  await screen.findByText('RPG');
  await act(async () => {});
  await unmount(); // flushes the pending profile save
  const saved = JSON.parse((await profileStore.getItem('profile:v1'))!);
  expect(saved.weights.RPG).toBe(0.5);
});

test('a category that is not a genre records no signal', async () => {
  const profileStore = memoryStore();
  const { unmount } = await renderApp('/category/sale', { profileStore });
  await screen.findByText(copy.chips.sale);
  await unmount();
  const raw = await profileStore.getItem('profile:v1');
  expect(raw === null || Object.keys(JSON.parse(raw).weights).length === 0).toBe(true);
});

test('unknown key shows the empty message with back', async () => {
  await renderApp('/category/bogus');
  expect(await screen.findByText(copy.noMatches)).toBeTruthy();
  expect(screen.getByRole('button', { name: copy.back })).toBeTruthy();
});

test('a failed load shows the error state with a back button', async () => {
  await renderApp('/category/all', { failFetch: true });
  expect(await screen.findByText(copy.loadError)).toBeTruthy();
  expect(screen.getByRole('button', { name: copy.back })).toBeTruthy();
});

test('watching here changes the profile while the For you list and its position stay the same', async () => {
  const profileStore = memoryStore({ 'genres:v1': '1' });
  const { unmount } = await renderApp('/', { profileStore });
  const forYou = await screen.findByTestId('feed-list');
  await fireEvent(forYou, 'layout', layout);
  // Move For you to its second item so a reset to the top would be visible.
  await fireEvent(within(forYou).getByTestId('feed-pager', all), 'scrollEndDrag', { nativeEvent: { contentOffset: { x: 0, y: 800 } } });
  const before = names(within(forYou));
  expect(before.length).toBeGreaterThan(1);

  await act(async () => { router.push('/category/genre:RPG'); });
  const lists = await screen.findAllByTestId('feed-list', all);
  // For you and the category (Discover is not mounted until its tab is shown).
  expect(lists).toHaveLength(2);
  const category = lists[1];
  await fireEvent(category, 'layout', layout);
  await fireEvent(within(category).getByTestId('feed-pager', all), 'scrollEndDrag', { nativeEvent: { contentOffset: { x: 0, y: 800 } } });
  expect(names(within(category)).every((n) => /^Game 5\d{3}$/.test(n))).toBe(true);

  await act(async () => { router.back(); });
  expect(screen).toHavePathname('/');
  const forYouAgain = await screen.findByTestId('feed-list');
  expect(names(within(forYouAgain))).toEqual(before);

  await unmount();
  const saved = JSON.parse((await profileStore.getItem('profile:v1'))!);
  // The genre visit plus the view that was left behind in the category.
  expect(saved.signalCount).toBeGreaterThan(1);
  expect(saved.seen.some((appid: number) => appid >= 5000)).toBe(true);
});

test('a category without games shows the filter message with back', async () => {
  await renderApp('/category/upcoming', { games: catalog.filter((g) => !g.comingSoon) });
  expect(await screen.findByText(copy.noMatches)).toBeTruthy();
  expect(screen.getByRole('button', { name: copy.back })).toBeTruthy();
});

test('on web, a category over a catalog with no playable trailer explains that web playback is coming', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  const hlsOnly = catalog.map((g) => ({ ...g, trailer: { hls: g.trailer.hls, thumbnail: g.trailer.thumbnail } }));
  await renderApp('/category/genre:RPG', { games: hlsOnly });
  expect(await screen.findByText(copy.webPlaybackSoon)).toBeTruthy();
  expect(screen.queryByText(copy.noMatches)).toBeNull();
  jest.restoreAllMocks();
});
