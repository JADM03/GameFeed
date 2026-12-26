import { act, fireEvent, screen, within } from '@testing-library/react-native';
import type { CatalogGame } from '@shared/catalog';
import { Platform, ScrollView } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import Index from '../app/index';
import { TrailerItem } from '../src/components/TrailerItem';
import { TIMELINE_HEIGHT } from '../src/components/Timeline';
import { TOP_BAR_HEIGHT } from '../src/components/TopBar';
import { CatalogDataProvider } from '../src/data/CatalogDataProvider';
import { MuteProvider } from '../src/feed/MuteProvider';
import { PlaybackProvider } from '../src/feed/PlaybackProvider';
import { useProfile } from '../src/feed/ProfileProvider';
import { ViewTracker } from '../src/feed/viewTracker';
import { en as copy } from '../src/i18n/strings';
import { catalog, prices as itemPrices } from './fixtures';
import { modalDismisser, fakeFetch, game, memoryStore, renderWithSettings as render } from './helpers';
import * as expoVideo from 'expo-video';

jest.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: jest.fn() }),
}));

const { players, resetPlayers } = expoVideo as unknown as typeof import('../__mocks__/expo-video');
const LONG_PRESS = 'trailer-long-press';
const WIDTH = 400;

function makeProps() {
  const tracker = {
    start: jest.fn(), progress: jest.fn(), ended: jest.fn(), errored: jest.fn(),
    pause: jest.fn(), resume: jest.fn(), finish: jest.fn(), currentAppid: catalog[0].appid as number | null,
  };
  return {
    game: catalog[0], prices: itemPrices, height: 800, mounted: true, active: true, muted: true, paused: false,
    userPaused: false, onTogglePause: jest.fn(), onToggleMute: jest.fn(), onInfo: jest.fn(),
    tracker: tracker as unknown as ViewTracker, platform: 'native' as const,
  };
}
let props = makeProps();
beforeEach(() => { resetPlayers(); props = makeProps(); });

async function mount(extra: Partial<React.ComponentProps<typeof TrailerItem>> = {}) {
  const view = await render(<PlaybackProvider><TrailerItem {...props} {...extra} /></PlaybackProvider>);
  await fireEvent(screen.getByTestId('long-press-zone'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: WIDTH, height: 772 } } });
  return view;
}
const hold = () => createGestureController(getByGestureTestId(LONG_PRESS));
/** Starts a hold at x and keeps the finger down. */
async function press(x: number) {
  const g = hold();
  await act(async () => { g.begin({ x, y: 300 }); g.activate({ x, y: 300 }); });
  return g;
}

describe('holding the screen', () => {
  test('holding the left or right edge plays at 2x and releasing restores the session speed', async () => {
    await mount();
    const [player] = players;
    for (const x of [20, 380]) {
      const g = await press(x);
      expect(player.playbackRate).toBe(2);
      expect(screen.getByText('2x ▸▸')).toBeTruthy();
      expect(screen.queryByText(copy.speed)).toBeNull();
      await act(async () => g.end());
      expect(player.playbackRate).toBe(1);
      expect(screen.queryByText('2x ▸▸')).toBeNull();
    }
  });

  test('the centre menu offers full screen', async () => {
    await mount();
    const g = await press(WIDTH / 2);
    await act(async () => g.end());
    const dismissed = modalDismisser();
    await fireEvent.press(screen.getByLabelText(copy.fullScreen));
    const { videoViews } = expoVideo as unknown as typeof import('../__mocks__/expo-video');
    // On iOS the video is presented only after the menu's modal is gone.
    expect(Platform.OS).toBe('ios');
    expect(videoViews[0].enterFullscreen).not.toHaveBeenCalled();
    await dismissed();
    expect(videoViews[0].enterFullscreen).toHaveBeenCalledTimes(1);
  });

  test('the edges are the outer 20 percent; the rest is the menu', async () => {
    await mount();
    const [player] = players;
    const g = await press(WIDTH * 0.2 + 1);
    expect(player.playbackRate).toBe(1);
    expect(screen.getByText(copy.speed)).toBeTruthy();
    await act(async () => g.end());
  });

  test('a vertical move during the hold cancels 2x and scrolls', async () => {
    await mount();
    const [player] = players;
    const g = await press(20);
    expect(player.playbackRate).toBe(2);
    // The native handler cancels once the finger travels; the feed's own scroll takes over.
    await act(async () => g.cancel());
    expect(player.playbackRate).toBe(1);
    expect(screen.queryByText('2x ▸▸')).toBeNull();
    expect(screen.queryByText(copy.speed)).toBeNull();
    expect(props.onTogglePause).not.toHaveBeenCalled();
  });

  test('changing item or lifting outside while holding restores the session speed', async () => {
    const view = await mount();
    const [player] = players;
    await press(20);
    expect(player.playbackRate).toBe(2);
    // The list moved to another game under the finger.
    await view.rerender(<PlaybackProvider><TrailerItem {...props} active={false} /></PlaybackProvider>);
    expect(player.playbackRate).toBe(1);
    expect(screen.queryByText('2x ▸▸')).toBeNull();

    // Lifting outside the video fails the gesture instead of ending it.
    await view.rerender(<PlaybackProvider><TrailerItem {...props} active /></PlaybackProvider>);
    const g = await press(380);
    expect(player.playbackRate).toBe(2);
    await act(async () => g.fail());
    expect(player.playbackRate).toBe(1);
  });

  test('holding the centre opens the menu with the five speeds and the current one checked', async () => {
    await mount();
    await press(200);
    for (const label of ['0.5x', copy.normalSpeed, '1.25x', '1.5x', '2x']) expect(screen.getByRole('button', { name: label })).toBeTruthy();
    expect(screen.getByRole('button', { name: copy.normalSpeed }).props.accessibilityState).toEqual(expect.objectContaining({ checked: true }));
    expect(screen.getByRole('button', { name: '1.5x' }).props.accessibilityState).toEqual(expect.objectContaining({ checked: false }));
  });

  test('the speed labels follow the app language', async () => {
    const { SettingsProvider } = require('../src/settings/SettingsProvider') as typeof import('../src/settings/SettingsProvider');
    const { memoryStore } = require('./helpers') as typeof import('./helpers');
    const { es } = require('../src/i18n/strings') as typeof import('../src/i18n/strings');
    await render(
      <SettingsProvider initial={{ version: 1, region: 'es', language: 'es', regionChosen: false, languageChosen: true, rotateToFullscreen: true, hideOffensive: true }} store={memoryStore()}>
        <PlaybackProvider><TrailerItem {...props} /></PlaybackProvider>
      </SettingsProvider>,
    );
    await fireEvent(screen.getByTestId('long-press-zone'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: WIDTH, height: 772 } } });
    await press(200);
    for (const label of ['0,5x', es.normalSpeed, '1,25x', '1,5x', '2x']) expect(await screen.findByRole('button', { name: label })).toBeTruthy();
  });

  test('choosing a speed changes it for every trailer', async () => {
    await render(
      <PlaybackProvider>
        <TrailerItem {...props} />
        <TrailerItem {...props} game={catalog[1]} active={false} />
      </PlaybackProvider>,
    );
    const [first, second] = players;
    const [zone] = screen.getAllByTestId('long-press-zone');
    await fireEvent(zone, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: WIDTH, height: 772 } } });
    const menuHold = await press(200);
    await act(async () => menuHold.end());
    await fireEvent.press(screen.getByRole('button', { name: '1.5x' }));
    expect(first.playbackRate).toBe(1.5);
    expect(second.playbackRate).toBe(1.5);
    expect(screen.queryByText(copy.speed)).toBeNull();
  });

  test('after choosing a speed, a hold goes to 2x and returns to the chosen speed', async () => {
    await mount();
    const [player] = players;
    const menuHold = await press(200);
    await act(async () => menuHold.end());
    await fireEvent.press(screen.getByRole('button', { name: '1.25x' }));
    const g = await press(20);
    expect(player.playbackRate).toBe(2);
    await act(async () => g.end());
    expect(player.playbackRate).toBe(1.25);
  });

  test('a long press does not pause or add to cart; tap and double tap still work', async () => {
    await mount();
    const item = screen.getByTestId('trailer-item');
    // Releasing after a hold reaches the item as a press: it must be swallowed.
    const g = await press(20);
    await act(async () => g.end());
    await fireEvent.press(item);
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(props.onTogglePause).not.toHaveBeenCalled();
    expect(screen.queryByTestId('heart-burst')).toBeNull();
    // Plain taps are untouched.
    await fireEvent.press(item);
    await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
    expect(props.onTogglePause).toHaveBeenCalledTimes(1);
    await fireEvent.press(item);
    await fireEvent.press(item);
    expect(screen.getByTestId('heart-burst')).toBeTruthy();
  });

  test('the timeline is outside the long press area, so a held scrub never starts 2x or the menu', async () => {
    await mount();
    const zone = screen.getByTestId('long-press-zone');
    expect(within(zone).queryByTestId('timeline')).toBeNull();
    expect(StyleSheetFlat(zone.props.style).bottom).toBeGreaterThanOrEqual(TIMELINE_HEIGHT);
  });

  test('with a safe area the timeline sits above the home indicator, the hold zone above the timeline and the 2x badge below the top bar', async () => {
    const insets = { top: 47, bottom: 34, left: 0, right: 0 };
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: WIDTH, height: 800 }, insets }}>
        <PlaybackProvider><TrailerItem {...props} /></PlaybackProvider>
      </SafeAreaProvider>,
    );
    const zone = screen.getByTestId('long-press-zone');
    await fireEvent(zone, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: WIDTH, height: 700 } } });
    expect(StyleSheetFlat(screen.getByTestId('timeline-bar').props.style).bottom).toBe(34);
    expect(StyleSheetFlat(zone.props.style).bottom).toBe(34 + TIMELINE_HEIGHT);
    const g = await press(20);
    expect(StyleSheetFlat(screen.getByTestId('hold-indicator').props.style).top).toBe(47 + TOP_BAR_HEIGHT + 12);
    await act(async () => g.end());
  });

  test('the long press is off while the item is not the active one', async () => {
    await mount({ active: false });
    const [player] = players;
    const g = await press(20);
    expect(player.playbackRate).toBe(1);
    expect(screen.queryByText('2x ▸▸')).toBeNull();
    await act(async () => g.end());
  });
});

function StyleSheetFlat(style: unknown): Record<string, number> {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean)) as Record<string, number>;
}

describe('not interested from the menu', () => {
  const games: CatalogGame[] = Array.from({ length: 8 }, (_, i) => game({ appid: i + 1, name: `Game ${i + 1}`, genres: [i % 2 === 0 ? 'Action' : 'RPG'] }));
  const entry = { initial: 2000, final: 2000, discountPercent: 0, formatted: '$20.00' };
  const routes = {
    '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games },
    '/prices/us.json': { version: 1, region: 'us', currency: 'USD', generatedAt: '2026-12-10T00:00:00Z', prices: Object.fromEntries(games.map((g) => [String(g.appid), entry])) },
  };
  const layout = { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } };
  const scrollTo = ScrollView.prototype.scrollTo as jest.Mock;
  let profile!: ReturnType<typeof useProfile>['profile'];
  function Spy() { profile = useProfile().profile; return null; }

  test('not interested from the menu hides, lowers the genres and advances', async () => {
    scrollTo.mockClear();
    await render(
      <CatalogDataProvider region="us" deps={{ fetchFn: fakeFetch(routes), store: memoryStore() }}>
        <MuteProvider><PlaybackProvider><Spy /><Index /></PlaybackProvider></MuteProvider>
      </CatalogDataProvider>,
    );
    await fireEvent(await screen.findByTestId('feed-list'), 'layout', layout);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    const [firstItem] = screen.getAllByTestId('trailer-item');
    const name = within(firstItem).getByText(/^Game \d+$/).props.children as string;
    const appid = Number(name.replace('Game ', ''));
    // For you has no side buttons: the menu is the only way to answer.
    expect(screen.queryByRole('button', { name: copy.notInterested })).toBeNull();
    await fireEvent(within(firstItem).getByTestId('long-press-zone'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 772 } } });
    await press(200);
    await fireEvent.press(screen.getByRole('button', { name: copy.notInterested }));
    expect(profile.hidden).toEqual([appid]);
    expect(profile.weights[appid % 2 === 1 ? 'Action' : 'RPG']).toBeLessThanOrEqual(-2);
    expect(scrollTo.mock.calls.filter(([a]) => a && typeof a === 'object' && a.animated === true)).toHaveLength(1);
    // The answered game stays rendered behind the user and the next item is the one shown.
    const all = { includeHiddenElements: true };
    const items = screen.getAllByTestId('trailer-item', all);
    expect(items[0]).toBe(firstItem);
    expect(within(items[0]).getByText(name, all)).toBeTruthy();
    const nextName = within(items[1]).getByText(/^Game \d+$/).props.children as string;
    expect(nextName).not.toBe(name);
    const playing = screen.getAllByTestId('video-view').filter((v) => v.props.player.playing);
    expect(playing).toHaveLength(1);
    expect(within(items[1]).getByTestId('video-view').props.player.playing).toBe(true);
  });
});
