import { act, fireEvent, screen, within } from 'expo-router/testing-library';
import { router } from 'expo-router';
import { en as copy } from '../src/i18n/strings';
import { fetchLiveGame, searchStore, type LiveOutcome, type StoreHit } from '../src/steam/storeApi';
import { catalog, seeded } from './fixtures';
import { game, memoryStore } from './helpers';
import { renderApp } from './routerHarness';
import { clearHits, rememberHits } from '../src/search/hitCache';
import { clearSearchMemo } from '../src/search/searchMemo';

jest.mock('../src/steam/storeApi', () => ({ ...jest.requireActual('../src/steam/storeApi'), fetchLiveGame: jest.fn(), searchStore: jest.fn() }));
const fetchLive = fetchLiveGame as jest.MockedFunction<typeof fetchLiveGame>;
const searchLive = searchStore as jest.MockedFunction<typeof searchStore>;

let random: jest.SpyInstance;
beforeEach(() => {
  random = jest.spyOn(Math, 'random').mockImplementation(seeded(7));
  fetchLive.mockReset();
  searchLive.mockReset().mockResolvedValue([]);
  clearHits();
  clearSearchMemo();
});
afterEach(() => random.mockRestore());

const layout = { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } };
const all = { includeHiddenElements: true };
const names = (root: ReturnType<typeof within>) => root.queryAllByText(/^(Game \d+|Store .*)$/, all).map((n) => n.props.children as string);
const price = { initial: 999, final: 999, discountPercent: 0, formatted: '$9.99' };
type OkGame = Extract<LiveOutcome, { kind: 'ok' }>['game'];
const liveGame = (appid: number, name: string, p: typeof price | null, over = {}): LiveOutcome => ({
  kind: 'ok', game: { ...game({ appid, name, genres: ['RPG'] }), tags: ['RPG'], trailer: null, ...over } as OkGame, price: p, currency: 'USD',
});
const hit = (appid: number, name: string): StoreHit => ({ appid, name, image: `img${appid}`, price, currency: 'USD', tags: ['RPG'], free: false });

async function openFeed(url: string, opts?: Parameters<typeof renderApp>[1]) {
  const view = await renderApp(url, opts);
  const list = await screen.findByTestId('feed-list');
  await fireEvent(list, 'layout', layout);
  return { view, list };
}

test('mode game starts with the tapped catalog game and continues with similar games', async () => {
  const { list } = await openFeed('/search-feed?mode=game&appid=5000');
  const shown = names(within(list));
  expect(shown[0]).toBe('Game 5000');
  expect(shown.length).toBeGreaterThan(1);
  expect(new Set(shown).size).toBe(shown.length);
  // The similar games share the tapped game's genre (the only RPG games are 5000-5049).
  expect(shown.slice(1).every((n) => /^Game 50\d\d$/.test(n))).toBe(true);
  expect(screen.getAllByText('Game 5000', all).length).toBeGreaterThan(0);
});

test('mode query lists catalog matches, then store matches, then similar games', async () => {
  searchLive.mockResolvedValue([hit(9001, 'Store Alpha'), hit(9002, 'Store Beta')]);
  fetchLive.mockImplementation(async (appid) => liveGame(appid, appid === 9001 ? 'Store Alpha' : 'Store Beta', price));
  const { list } = await openFeed('/search-feed?mode=query&q=Game%205003');
  // The catalog has exactly one match, so the list is: it, both store hits, then similar games.
  const shown = names(within(list));
  expect(shown.slice(0, 3)).toEqual(['Game 5003', 'Store Alpha', 'Store Beta']);
  expect(shown.length).toBeGreaterThan(3);
  expect(searchLive).toHaveBeenCalledWith('Game 5003', 'us', 'english', expect.anything());
});

test('mode query still works from the catalog when the store fails', async () => {
  searchLive.mockRejectedValue(new Error('offline'));
  const { list } = await openFeed('/search-feed?mode=query&q=Game%205003');
  expect(names(within(list))[0]).toBe('Game 5003');
});

test('unavailable tapped game still opens its page and similar games follow', async () => {
  fetchLive.mockResolvedValue(liveGame(9001, 'Store Far Away', null));
  const { list } = await openFeed('/search-feed?mode=game&appid=9001');
  expect(await screen.findByText(copy.notAvailableRegion, all)).toBeTruthy();
  expect(screen.getByRole('button', { name: copy.viewOnSteam, ...all })).toBeTruthy();
  const shown = names(within(list));
  expect(shown[0]).toBe('Store Far Away');
  expect(shown.length).toBeGreaterThan(1);
  expect(shown.slice(1).every((n) => /^Game 50\d\d$/.test(n))).toBe(true);
});

test('a tapped store game that cannot load (failure or adult) shows none of its data and similar catalog games follow', async () => {
  rememberHits([hit(9001, 'Store Secret')]);
  fetchLive.mockResolvedValue({ kind: 'adult' });
  const { list } = await openFeed('/search-feed?mode=game&appid=9001');
  await act(async () => {});
  const shown = names(within(list));
  expect(shown.length).toBeGreaterThan(1);
  expect(shown.every((n) => /^Game 50\d\d$/.test(n))).toBe(true);
  expect(screen.queryByText('Store Secret', all)).toBeNull();
  expect(screen.queryByText(copy.notAvailable, all)).toBeNull();
  expect(screen.getByText(copy.similarGames)).toBeTruthy();
});

test('a tapped game the store cannot describe leaves the empty message', async () => {
  fetchLive.mockResolvedValue({ kind: 'failed' });
  await renderApp('/search-feed?mode=game&appid=9001');
  expect(await screen.findByText(copy.noMatches)).toBeTruthy();
});

test('shows the game name as the title and a back button', async () => {
  await renderApp('/search-feed?mode=game&appid=5000');
  expect(await screen.findByText('Game 5000')).toBeTruthy();
  expect(screen.getByRole('button', { name: copy.back })).toBeTruthy();
});

test('watching in the search feed records signals for for you', async () => {
  fetchLive.mockResolvedValue(liveGame(9001, 'Store Indie', price, { genres: ['Indie'], trailer: { hls: 'h', mp4: 'm', thumbnail: 't' } }));
  const profileStore = memoryStore();
  const { view, list } = await openFeed('/search-feed?mode=game&appid=9001', { profileStore });
  await screen.findAllByText('Store Indie', all);
  await act(async () => {});
  const pager = within(list).getByTestId('feed-pager', all);
  await fireEvent(pager, 'scrollEndDrag', { nativeEvent: { contentOffset: { x: 0, y: 800 } } });
  await fireEvent(pager, 'scrollEndDrag', { nativeEvent: { contentOffset: { x: 0, y: 1600 } } });
  await view.unmount();
  const saved = JSON.parse((await profileStore.getItem('profile:v1'))!);
  expect(saved.signalCount).toBeGreaterThan(0);
  // The store game counts through its own genres, and the catalog game that followed through its.
  expect(saved.weights.Indie).toBeDefined();
  expect(saved.seen).toContain(9001);
  expect(saved.seen.some((appid: number) => appid >= 5000)).toBe(true);
});

test('for you keeps its position after visiting the search feed', async () => {
  await renderApp('/');
  const forYou = await screen.findByTestId('feed-list');
  await fireEvent(forYou, 'layout', layout);
  await fireEvent(within(forYou).getByTestId('feed-pager', all), 'scrollEndDrag', { nativeEvent: { contentOffset: { x: 0, y: 800 } } });
  const before = names(within(forYou));
  expect(before.length).toBeGreaterThan(1);

  await act(async () => { router.push('/search-feed?mode=game&appid=5000'); });
  const lists = await screen.findAllByTestId('feed-list', all);
  expect(lists).toHaveLength(2);
  await fireEvent(lists[1], 'layout', layout);
  expect(names(within(lists[1]))[0]).toBe('Game 5000');

  await act(async () => { router.back(); });
  expect(screen).toHavePathname('/');
  expect(names(within(await screen.findByTestId('feed-list')))).toEqual(before);
});

test('mode query does not wait for a slow store and does not reshuffle once started', async () => {
  jest.useFakeTimers();
  try {
    let answer: (h: StoreHit[]) => void = () => {};
    searchLive.mockReturnValue(new Promise<StoreHit[]>((r) => { answer = r; }));
    fetchLive.mockImplementation(async (appid) => liveGame(appid, 'Store Late', price));
    await renderApp('/search-feed?mode=query&q=Game%205003');
    const list = await screen.findByTestId('feed-list', { timeout: 100 }).catch(() => null);
    expect(list).toBeNull();
    await act(async () => { jest.advanceTimersByTime(2600); });
    const started = await screen.findByTestId('feed-list');
    await fireEvent(started, 'layout', layout);
    expect(names(within(started))[0]).toBe('Game 5003');
    await act(async () => { answer([hit(9001, 'Store Late')]); });
    expect(names(within(started))).not.toContain('Store Late');
  } finally { jest.useRealTimers(); }
});

test('a catalog without tags (published before tags existed) opens both search feed modes', async () => {
  const tagless = catalog.map(({ tags: _tags, ...rest }) => rest as unknown as typeof catalog[number]);
  const first = await openFeed('/search-feed?mode=game&appid=5000', { games: tagless });
  const shown = names(within(first.list));
  expect(shown[0]).toBe('Game 5000');
  expect(shown.length).toBeGreaterThan(1);
  await first.view.unmount();
  const second = await openFeed('/search-feed?mode=query&q=Game%205003', { games: tagless });
  expect(names(within(second.list))[0]).toBe('Game 5003');
});

test('mode query with no catalog match keeps waiting for the store past 2.5 s', async () => {
  jest.useFakeTimers();
  try {
    let answer: (h: StoreHit[]) => void = () => {};
    searchLive.mockReturnValue(new Promise<StoreHit[]>((r) => { answer = r; }));
    fetchLive.mockImplementation(async (appid) => liveGame(appid, 'Store Slow', price));
    await renderApp('/search-feed?mode=query&q=Zzzz%20Nothing');
    await act(async () => { jest.advanceTimersByTime(6000); });
    expect(screen.queryByTestId('feed-list')).toBeNull();
    expect(screen.queryByText(copy.noResults('Zzzz Nothing'))).toBeNull();
    await act(async () => { answer([hit(9001, 'Store Slow')]); });
    const list = await screen.findByTestId('feed-list');
    await fireEvent(list, 'layout', layout);
    expect(names(within(list))[0]).toBe('Store Slow');
  } finally { jest.useRealTimers(); }
});

test('a query the store answers with nothing ends in the empty message', async () => {
  searchLive.mockResolvedValue([]);
  await renderApp('/search-feed?mode=query&q=Zzzz%20Nothing');
  expect(await screen.findByText(copy.noResults('Zzzz Nothing'))).toBeTruthy();
});

test('an adult store game leaves the feed and its name never shows; failed and unavailable matches are skipped in mode query', async () => {
  searchLive.mockResolvedValue([hit(9001, 'Store Adult'), hit(9002, 'Store Broken'), hit(9003, 'Store Faraway'), hit(9004, 'Store Fine')]);
  fetchLive.mockImplementation(async (appid): Promise<LiveOutcome> => {
    if (appid === 9001) return { kind: 'adult' };
    if (appid === 9002) return { kind: 'failed' };
    if (appid === 9003) return liveGame(9003, 'Store Faraway', null);
    return liveGame(9004, 'Store Fine', price);
  });
  const { list } = await openFeed('/search-feed?mode=query&q=Game%205003');
  await act(async () => {});
  await act(async () => {});
  const shown = names(within(list));
  expect(shown.slice(0, 2)).toEqual(['Game 5003', 'Store Fine']);
  for (const gone of ['Store Adult', 'Store Broken', 'Store Faraway']) expect(shown).not.toContain(gone);
  expect(screen.queryByText('Store Adult', all)).toBeNull();
  expect(screen.queryByText(copy.notAvailable, all)).toBeNull();
  expect(screen.queryByText(copy.notAvailableRegion, all)).toBeNull();
});

test('a game once marked Not interested still opens first when it is tapped', async () => {
  const profileStore = memoryStore();
  await profileStore.setItem('profile:v1', JSON.stringify({ version: 1, weights: {}, signalCount: 0, seen: [], hidden: [5000] }));
  const { list } = await openFeed('/search-feed?mode=game&appid=5000', { profileStore });
  await act(async () => {});
  expect(names(within(list))[0]).toBe('Game 5000');
});
