import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { renderWithSettings as render } from './helpers';
import { Platform } from 'react-native';
import type { CatalogGame, RegionPrices } from '@shared/catalog';
import * as expoVideo from 'expo-video';
import Index from '../app/index';
import { en as copy } from '../src/i18n/strings';
import type { KeyValueStore } from '../src/data/catalogClient';
import { CatalogDataProvider } from '../src/data/CatalogDataProvider';
import { MuteProvider } from '../src/feed/MuteProvider';
import { ProfileProvider } from '../src/feed/ProfileProvider';
import { ViewTracker } from '../src/feed/viewTracker';
import { catalog, prices, seeded } from './fixtures';
import { fakeFetch, memoryStore } from './helpers';

const { players, resetPlayers } = expoVideo as unknown as typeof import('../__mocks__/expo-video');
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: mockPush }),
}));

const catalogWithoutUpcoming = catalog.filter((g) => !g.comingSoon);
const pricesUs: RegionPrices = { ...prices, region: 'us', currency: 'USD' };

function renderFeedScreen({ catalog: games, fetchFn, profileStore = memoryStore({ 'genres:v1': '1' }) }: { catalog: CatalogGame[]; fetchFn?: typeof fetch; profileStore?: KeyValueStore }) {
  const routes = { '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games }, '/prices/us.json': pricesUs };
  return render(
    <CatalogDataProvider region="us" deps={{ fetchFn: fetchFn ?? fakeFetch(routes), store: memoryStore() }}>
      <ProfileProvider store={profileStore}>
        <MuteProvider>
          <Index />
        </MuteProvider>
      </ProfileProvider>
    </CatalogDataProvider>,
  );
}

let random: jest.SpyInstance;
beforeEach(() => { resetPlayers(); mockPush.mockClear(); random = jest.spyOn(Math, 'random').mockImplementation(seeded(7)); });
afterEach(() => random.mockRestore());

test('a load error shows the error state and retry loads the feed', async () => {
  let fail = true;
  const ok = fakeFetch({ '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games: catalogWithoutUpcoming }, '/prices/us.json': pricesUs });
  const fetchFn = ((input: Parameters<typeof fetch>[0]) => (fail ? fakeFetch({})(input) : ok(input))) as typeof fetch;
  await renderFeedScreen({ catalog: catalogWithoutUpcoming, fetchFn });
  expect(await screen.findByText(copy.loadError)).toBeTruthy();
  fail = false;
  await fireEvent.press(screen.getByText(copy.retry));
  expect(await screen.findByTestId('feed-list')).toBeTruthy();
  expect(screen.queryByText(copy.loadError)).toBeNull();
});

test('"For you" with nothing to show does not talk about a filter', async () => {
  await renderFeedScreen({ catalog: [] });
  expect(await screen.findByText(copy.noGames)).toBeTruthy();
  expect(screen.queryByText(copy.noMatches)).toBeNull();
});

describe('on web', () => {
  beforeEach(() => { jest.replaceProperty(Platform, 'OS', 'web'); });
  afterEach(() => { jest.restoreAllMocks(); });

  test('a catalog with no web-playable trailer explains that web playback is coming', async () => {
    const hlsOnly = catalogWithoutUpcoming.map((g) => ({ ...g, trailer: { hls: g.trailer.hls, thumbnail: g.trailer.thumbnail } }));
    await renderFeedScreen({ catalog: hlsOnly });
    expect(await screen.findByText(copy.webPlaybackSoon)).toBeTruthy();
    expect(screen.queryByText(copy.noGames)).toBeNull();
  });
});

describe('cart header', () => {
  afterEach(() => jest.useRealTimers());

  test('shows the cart count after adding from the rail and navigates to cart and settings', async () => {
    await renderFeedScreen({ catalog: catalogWithoutUpcoming });
    await screen.findByTestId('feed-list');
    expect(screen.queryByText('1')).toBeNull();
    await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
    const [first] = screen.getAllByTestId('trailer-item');
    await fireEvent.press(within(first).getByLabelText(copy.addToCart));
    expect(screen.getByText('1')).toBeTruthy();
    expect(screen.getByLabelText(`${copy.cart} (1)`)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(`${copy.cart} (1)`));
    expect(mockPush).toHaveBeenCalledWith('/cart');
    await fireEvent.press(screen.getByLabelText(copy.settings));
    expect(mockPush).toHaveBeenCalledWith('/settings');
  });

  test('without items the cart has no badge', async () => {
    await renderFeedScreen({ catalog: catalogWithoutUpcoming });
    await screen.findByTestId('feed-list');
    expect(screen.getByRole('button', { name: copy.cart })).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
  });
});

describe('tap to pause', () => {
  afterEach(() => jest.useRealTimers());

  async function renderLaidOutFeed() {
    await renderFeedScreen({ catalog: catalogWithoutUpcoming });
    await screen.findByTestId('feed-list');
    await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
    jest.useFakeTimers();
  }
  const tapOnce = async () => {
    await fireEvent.press(screen.getAllByTestId('trailer-item')[0]);
    await act(async () => { jest.advanceTimersByTime(300); });
  };

  test('pausing then swiping starts the next trailer playing', async () => {
    await renderLaidOutFeed();
    const [first, second] = players;
    expect(first.playing).toBe(true);
    await tapOnce();
    expect(first.playing).toBe(false);
    expect(screen.getByTestId('play-icon')).toBeTruthy();
    await fireEvent(screen.getByTestId('feed-pager'), 'scrollEndDrag', { nativeEvent: { contentOffset: { x: 0, y: 800 } } });
    expect(second.playing).toBe(true);
    expect(screen.queryByTestId('play-icon')).toBeNull();
  });

  test('a second tap resumes the same trailer', async () => {
    await renderLaidOutFeed();
    await tapOnce();
    await tapOnce();
    expect(players[0].playing).toBe(true);
    expect(screen.queryByTestId('play-icon')).toBeNull();
  });

  test('time paused does not count as watching', async () => {
    const pause = jest.spyOn(ViewTracker.prototype, 'pause');
    const resume = jest.spyOn(ViewTracker.prototype, 'resume');
    await renderLaidOutFeed();
    pause.mockClear();
    resume.mockClear();
    await tapOnce();
    expect(pause).toHaveBeenCalled();
    await tapOnce();
    expect(resume).toHaveBeenCalled();
    pause.mockRestore();
    resume.mockRestore();
  });
});

describe('tabs', () => {
  test('only For you and Discover tabs are shown', async () => {
    await renderFeedScreen({ catalog: catalogWithoutUpcoming });
    await screen.findByTestId('feed-list');
    expect(screen.getByRole('button', { name: copy.tabs.forYou })).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.tabs.discover })).toBeTruthy();
    expect(screen.queryByText(copy.chips.sale)).toBeNull();
    expect(screen.queryByText(copy.chips.new)).toBeNull();
    expect(screen.queryByText(copy.chips.upcoming)).toBeNull();
  });

  test('switching tabs pauses the other feed and keeps its position', async () => {
    await renderFeedScreen({ catalog: catalogWithoutUpcoming });
    await screen.findByTestId('feed-list');
    await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
    await fireEvent(screen.getByTestId('feed-pager'), 'scrollEndDrag', { nativeEvent: { contentOffset: { x: 0, y: 800 } } });
    const feedPlayerCount = players.length;
    expect(players[1].playing).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: copy.tabs.discover }));
    expect(players.slice(0, feedPlayerCount).every((p) => !p.playing)).toBe(true);
    await act(async () => {});
    await fireEvent(screen.getAllByTestId('feed-list')[0], 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
    expect(players.slice(feedPlayerCount).some((p) => p.playing)).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: copy.tabs.forYou }));
    expect(players[1].playing).toBe(true);
    expect(players.slice(feedPlayerCount).every((p) => !p.playing)).toBe(true);
  });

  test('the search bar opens /search', async () => {
    await renderFeedScreen({ catalog: catalogWithoutUpcoming });
    await screen.findByTestId('feed-list');
    await fireEvent.press(screen.getByRole('button', { name: copy.searchPlaceholder }));
    expect(mockPush).toHaveBeenCalledWith('/search');
  });
});
