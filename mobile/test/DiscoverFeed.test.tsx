import { act, fireEvent, screen, within } from '@testing-library/react-native';
import type { CatalogGame, RegionPrices } from '@shared/catalog';
import { ScrollView } from 'react-native';
import Index from '../app/index';
import { CatalogDataProvider } from '../src/data/CatalogDataProvider';
import type { KeyValueStore } from '../src/data/catalogClient';
import { MuteProvider } from '../src/feed/MuteProvider';
import { emptyProfile } from '../src/feed/profile';
import { ProfileProvider, useProfile } from '../src/feed/ProfileProvider';
import { en as copy } from '../src/i18n/strings';
import { useSaved } from '../src/saved/SavedProvider';
import { INTERESTED } from '../src/saved/saved';
import { seeded } from './fixtures';
import { fakeFetch, game, memoryStore, renderWithSettings as render } from './helpers';

jest.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: jest.fn() }),
}));

// Small batches that load only when asked, so the end of the list is reachable with few games.
jest.mock('../src/feed/config', () => {
  const actual = jest.requireActual('../src/feed/config');
  return { ...actual, FEED_CONFIG: { ...actual.FEED_CONFIG, batchSize: 3, loadMoreThreshold: 0 } };
});

const entry = { initial: 2000, final: 2000, discountPercent: 0, formatted: '$20.00' };
const makeGames = (n: number): CatalogGame[] => Array.from({ length: n }, (_, i) => game({
  appid: i + 1, name: `Game ${i + 1}`, genres: [i % 2 === 0 ? 'Action' : 'RPG'],
}));
const pricesFor = (games: CatalogGame[]): RegionPrices => ({
  version: 1, region: 'us', currency: 'USD', generatedAt: '2026-12-10T00:00:00Z',
  prices: Object.fromEntries(games.map((g) => [String(g.appid), entry])),
});

type Probe = { profile: ReturnType<typeof useProfile>['profile']; saved: ReturnType<typeof useSaved>['state'] };
const probe = {} as Probe;
function Spy() {
  const { profile } = useProfile();
  const { state } = useSaved();
  probe.profile = profile;
  probe.saved = state;
  return null;
}

const layout = { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } };
const scrollTo = ScrollView.prototype.scrollTo as jest.Mock;

let random: jest.SpyInstance;
beforeEach(() => { scrollTo.mockClear(); random = jest.spyOn(Math, 'random').mockImplementation(seeded(5)); });
afterEach(() => random.mockRestore());

async function openDiscover(n = 25, profileStore: KeyValueStore = memoryStore({ 'genres:v1': '1' }), onRendered?: () => Promise<void>) {
  const games = makeGames(n);
  const routes = { '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games }, '/prices/us.json': pricesFor(games) };
  await render(
    <CatalogDataProvider region="us" deps={{ fetchFn: fakeFetch(routes), store: memoryStore() }}>
      <ProfileProvider store={profileStore}>
        <MuteProvider>
          <Spy />
          <Index />
        </MuteProvider>
      </ProfileProvider>
    </CatalogDataProvider>,
  );
  await onRendered?.();
  await fireEvent(await screen.findByTestId('feed-list'), 'layout', layout);
  await fireEvent.press(screen.getByRole('button', { name: copy.tabs.discover }));
  await act(async () => {});
  await fireEvent(screen.getByTestId('feed-list'), 'layout', layout);
  // Lets FlashList finish its own timer-driven load inside act.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

/** The pages next to the one on screen are rendered but hidden from screen readers. */
const ALL = { includeHiddenElements: true };
const pages = () => within(screen.getByTestId('feed-list')).getAllByTestId('trailer-item', ALL);
/** Names of the rendered items, in list order. */
const names = () => pages().map((el) => within(el).getByText(/^Game \d+$/, ALL).props.children as string);
const itemFor = (name: string) => pages().find((el) => within(el).queryByText(name, ALL) !== null)!;
const press = (name: string, label: string) => fireEvent.press(within(itemFor(name)).getByRole('button', { name: label, ...ALL }));
const appidOf = (name: string) => Number(name.replace('Game ', ''));
const scrollEnd = (page: number) => fireEvent(screen.getByTestId('feed-pager'), 'scrollEndDrag', { nativeEvent: { contentOffset: { x: 0, y: 800 * page } } });
/** Names whose trailer player is mounted: the active item and its neighbours. */
const mountedNames = () => pages()
  .filter((el) => within(el).queryByTestId('video-view', ALL) !== null)
  .map((el) => within(el).getByText(/^Game \d+$/, ALL).props.children as string);
const advances = () => scrollTo.mock.calls.filter(([arg]) => arg && typeof arg === 'object' && arg.animated === true);

test('discover shows the same vertical feed as for you, with no queue progress, skip or undo', async () => {
  await openDiscover();
  expect(screen.getByTestId('feed-pager')).toBeTruthy();
  expect(screen.queryByText(/^\d+ \/ \d+$/)).toBeNull();
  expect(screen.queryByText('Skip')).toBeNull();
  expect(screen.queryByText('Undo')).toBeNull();
  expect(screen.queryByText('Queue finished')).toBeNull();
  expect(screen.getAllByRole('button', { name: copy.notInterested }).length).toBeGreaterThan(0);
});

test('not interested hides the game, lowers its genres and scrolls to the next one with animation', async () => {
  await openDiscover();
  const [first, second] = names();
  expect(mountedNames()).toEqual(names().slice(0, 2));
  const genre = (n: number) => (n % 2 === 1 ? 'Action' : 'RPG');
  await press(first, copy.notInterested);
  expect(probe.profile.hidden).toEqual([appidOf(first)]);
  expect(probe.profile.weights[genre(appidOf(first))]).toBeLessThanOrEqual(-2);
  expect(advances()).toHaveLength(1);
  expect(mountedNames()).toEqual(names().slice(0, 3));
  // The hidden game stays behind in the list and the next one is now the active one.
  expect(screen.getAllByText(first, ALL).length).toBeGreaterThan(0);
  expect(screen.getAllByText(second, ALL).length).toBeGreaterThan(0);
});

test('two quick taps on not interested hide one game and advance once', async () => {
  await openDiscover();
  const [first] = names();
  const button = within(itemFor(first)).getByRole('button', { name: copy.notInterested, ...ALL });
  await fireEvent.press(button);
  await fireEvent.press(button);
  expect(mountedNames()).toEqual(names().slice(0, 3));
  expect(probe.profile.hidden).toEqual([appidOf(first)]);
  expect(advances()).toHaveLength(1);
  const genre = appidOf(first) % 2 === 1 ? 'Action' : 'RPG';
  expect(probe.profile.weights[genre]).toBeGreaterThanOrEqual(-3);
});

test('not interested on the last loaded game loads more and advances; with nothing left the empty state shows', async () => {
  await openDiscover(5);
  expect(names()).toHaveLength(3);
  await press(names()[2], copy.notInterested);
  // The fourth game arrived with the next batch and is the active one now.
  expect(names()).toHaveLength(5);
  expect(advances()).toHaveLength(1);
  expect(mountedNames()).toEqual(names().slice(2, 5));
  await press(names()[3], copy.notInterested);
  expect(advances()).toHaveLength(2);
  // Nothing is left after the fifth: it is hidden and the empty state shows instead of a stuck list.
  await press(names()[4], copy.notInterested);
  expect(probe.profile.hidden).toHaveLength(3);
  expect(screen.getByText(copy.nothingToDiscover)).toBeTruthy();
  expect(screen.queryByTestId('feed-pager')).toBeNull();
});

test('interested saves to the Me interesa folder, raises its genres, marks the button and does not advance', async () => {
  await openDiscover();
  const [first] = names();
  const id = appidOf(first);
  await press(first, copy.like);
  expect(probe.saved.games[String(id)].folders).toEqual([INTERESTED]);
  const genre = id % 2 === 1 ? 'Action' : 'RPG';
  expect(probe.profile.weights[genre]).toBe(3);
  // The heart is filled by «Interested»; without a like it still announces «Like».
  expect(within(itemFor(first)).getByRole('button', { name: copy.like, selected: false })).toBeTruthy();
  expect(advances()).toHaveLength(0);
  await press(first, copy.like);
  expect(probe.profile.weights[genre]).toBe(3);
});

test('switching tabs keeps the position in both feeds and plays only the shown one', async () => {
  await openDiscover();
  const hidden = { includeHiddenElements: true };
  const listOf = (tab: 'forYou' | 'discover') => screen.getAllByTestId('feed-list', hidden)[tab === 'forYou' ? 0 : 1];
  /** Items holding a player (the active one and its neighbours) in a list, shown or not. */
  const mountedIn = (tab: 'forYou' | 'discover') => within(listOf(tab)).getAllByTestId('trailer-item', hidden)
    .filter((el) => within(el).queryByTestId('video-view', hidden) !== null)
    .map((el) => within(el).getByText(/^Game \d+$/, hidden).props.children as string);
  const playingIn = (tab: 'forYou' | 'discover') => within(listOf(tab)).queryAllByTestId('video-view', hidden)
    .filter((v) => v.props.player.playing).length;
  const show = async (label: string) => { await fireEvent.press(screen.getByRole('button', { name: label })); await act(async () => {}); };

  const discoverStart = mountedIn('discover');
  await scrollEnd(1);
  const discoverMoved = mountedIn('discover');
  expect(discoverMoved).toHaveLength(3);
  expect(discoverMoved).not.toEqual(discoverStart);
  expect(playingIn('discover')).toBeGreaterThan(0);

  await show(copy.tabs.forYou);
  expect(playingIn('discover')).toBe(0);
  await scrollEnd(1);
  const forYouMoved = mountedIn('forYou');
  expect(forYouMoved).toHaveLength(3);
  expect(playingIn('forYou')).toBeGreaterThan(0);
  expect(playingIn('discover')).toBe(0);

  await show(copy.tabs.discover);
  expect(mountedIn('discover')).toEqual(discoverMoved);
  expect(mountedIn('forYou')).toEqual(forYouMoved);
  expect(playingIn('discover')).toBeGreaterThan(0);
  expect(playingIn('forYou')).toBe(0);

  await show(copy.tabs.forYou);
  expect(mountedIn('forYou')).toEqual(forYouMoved);
  expect(mountedIn('discover')).toEqual(discoverMoved);
  expect(playingIn('forYou')).toBeGreaterThan(0);
  expect(playingIn('discover')).toBe(0);
});

test('an old discover:v1 entry is removed at startup', async () => {
  const store = memoryStore({ 'genres:v1': '1', 'discover:v1': JSON.stringify({ appids: [1], index: 0, interested: 0 }) });
  await openDiscover(5, store);
  expect(await store.getItem('discover:v1')).toBeNull();
});

test('the feed waits for a profile that loads after the catalog, so Discover shows no hidden or liked game', async () => {
  const stored = { ...emptyProfile(), weights: { Action: 5 }, hidden: [2, 4], signalCount: 1 };
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const base = memoryStore({ 'profile:v1': JSON.stringify(stored) });
  await openDiscover(10, { ...base, getItem: async (k) => { await gate; return base.getItem(k); } }, async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(screen.queryByTestId('feed-list')).toBeNull();
    await act(async () => { release(); });
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  // Odd games are Action (liked, score 5); 2 and 4 are hidden: only 6, 8 and 10 may show.
  expect(names().sort()).toEqual(['Game 10', 'Game 6', 'Game 8']);
});

test('a game hidden before this session never shows in Discover, even when it was built into the list', async () => {
  const stored = { ...emptyProfile(), hidden: [2] };
  await openDiscover(10, memoryStore({ 'profile:v1': JSON.stringify(stored) }));
  expect(names()).not.toContain('Game 2');
});

test('Discover is not mounted until its tab is first shown, and stays mounted afterwards', async () => {
  const games = makeGames(10);
  const routes = { '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games }, '/prices/us.json': pricesFor(games) };
  await render(
    <CatalogDataProvider region="us" deps={{ fetchFn: fakeFetch(routes), store: memoryStore() }}>
      <ProfileProvider store={memoryStore({ 'genres:v1': '1' })}><MuteProvider><Index /></MuteProvider></ProfileProvider>
    </CatalogDataProvider>,
  );
  const lists = () => screen.queryAllByTestId('feed-list', { includeHiddenElements: true }).length;
  await screen.findByTestId('feed-list');
  expect(lists()).toBe(1);
  await fireEvent.press(screen.getByRole('button', { name: copy.tabs.discover }));
  expect(lists()).toBe(2);
  await fireEvent.press(screen.getByRole('button', { name: copy.tabs.forYou }));
  expect(lists()).toBe(2);
});
