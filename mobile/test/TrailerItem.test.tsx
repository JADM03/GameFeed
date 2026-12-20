import { act, fireEvent, screen } from '@testing-library/react-native';
import * as React from 'react';
import { Platform, Pressable, Text } from 'react-native';
import { useSettings } from '../src/settings/SettingsProvider';
import { useCart } from '../src/cart/CartProvider';
import { useSaved } from '../src/saved/SavedProvider';
import { LikesContext } from '../src/social/LikesProvider';
import { renderWithSettings as render } from './helpers';
import * as expoVideo from 'expo-video';
import * as overlayModule from '../src/components/GameOverlay';
import { TrailerItem } from '../src/components/TrailerItem';
import { en as copy } from '../src/i18n/strings';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as ExpoSensors from 'expo-sensors';
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { ViewTracker } from '../src/feed/viewTracker';
import { catalog, prices } from './fixtures';
import { TextPrompt } from '../src/components/TextPrompt';
import { UsernamePrompt } from '../src/components/UsernamePrompt';
import { FolderSheet } from '../src/components/FolderSheet';

// expo-video resolves to mobile/__mocks__/expo-video.tsx automatically (no jest.mock call needed).
// Import it through 'expo-video' so the test sees the same instance the components use.
const { emitStatus, players, resetPlayers } = expoVideo as unknown as typeof import('../__mocks__/expo-video');

function makeProps() {
  const tracker = {
    start: jest.fn(), progress: jest.fn(), ended: jest.fn(), errored: jest.fn(),
    pause: jest.fn(), resume: jest.fn(), finish: jest.fn(), currentAppid: catalog[0].appid as number | null,
  };
  return {
    game: catalog[0], prices, height: 800, mounted: true, active: true, muted: true, paused: false,
    userPaused: false, onTogglePause: jest.fn(), onToggleMute: jest.fn(), onInfo: jest.fn(), tracker: tracker as unknown as ViewTracker & typeof tracker, platform: 'native' as const,
  };
}
let props = makeProps();
const { accelerometerListeners, resetAccelerometer } = ExpoSensors as unknown as typeof import('../__mocks__/expo-sensors');
const { emitOrientation, resetOrientation } = ScreenOrientation as unknown as typeof import('../__mocks__/expo-screen-orientation');
beforeEach(() => { resetPlayers(); resetOrientation(); resetAccelerometer(); props = makeProps(); });

test('far items show only the thumbnail', async () => {
  await render(<TrailerItem {...props} mounted={false} active={false} />);
  expect(screen.queryByTestId('video-view')).toBeNull();
  expect(screen.getByTestId('thumbnail')).toBeTruthy();
  expect(players).toHaveLength(0);
});
test('active item plays, preloaded neighbour stays paused', async () => {
  await render(<TrailerItem {...props} mounted active />);
  const [fakePlayer] = players;
  expect(fakePlayer.play).toHaveBeenCalled();
  expect(fakePlayer.loop).toBe(true);
  expect(fakePlayer.timeUpdateEventInterval).toBe(0.25);
  await render(<TrailerItem {...props} mounted active={false} />);
  const fakePlayer2 = players[1];
  expect(fakePlayer2.play).not.toHaveBeenCalled();
});
test('player error shows thumbnail with "Trailer unavailable" and marks the view as errored', async () => {
  await render(<TrailerItem {...props} mounted active />);
  await act(async () => emitStatus('error'));
  expect(screen.getByText(copy.trailerUnavailable)).toBeTruthy();
  expect(screen.queryByTestId('video-view')).toBeNull();
  expect(props.tracker.errored).toHaveBeenCalled();
});
test('progress and loop end feed the tracker only while active', async () => {
  await render(<TrailerItem {...props} mounted active />);
  const [player] = players;
  player.duration = 40;
  await act(async () => { player.emit('timeUpdate', { currentTime: 10 }); player.emit('playToEnd'); });
  expect(props.tracker.progress).toHaveBeenCalledWith(0.25);
  expect(props.tracker.ended).toHaveBeenCalledTimes(1);
  await screen.rerender(<TrailerItem {...props} mounted active={false} />);
  await act(async () => { player.emit('timeUpdate', { currentTime: 20 }); player.emit('playToEnd'); });
  expect(props.tracker.progress).toHaveBeenCalledTimes(1);
  expect(props.tracker.ended).toHaveBeenCalledTimes(1);
});
test('pause and mute', async () => {
  await render(<TrailerItem {...props} mounted active />);
  const [player] = players;
  expect(player.muted).toBe(true);
  await screen.rerender(<TrailerItem {...props} mounted active paused muted={false} />);
  expect(player.pause).toHaveBeenCalled();
  expect(player.muted).toBe(false);
});
describe('double tap and cart', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

  test('a single tap calls onTogglePause and not mute', async () => {
    await render(<TrailerItem {...props} />);
    await fireEvent.press(screen.getByTestId('trailer-item'));
    await wait(249);
    expect(props.onTogglePause).not.toHaveBeenCalled();
    await wait(1);
    expect(props.onTogglePause).toHaveBeenCalledTimes(1);
    expect(props.onToggleMute).not.toHaveBeenCalled();
  });

  test('shows the play icon while userPaused', async () => {
    await render(<TrailerItem {...props} />);
    expect(screen.queryByTestId('play-icon')).toBeNull();
    await screen.rerender(<TrailerItem {...props} userPaused />);
    expect(screen.getByTestId('play-icon')).toBeTruthy();
  });

  test('the volume button only shows while paused', async () => {
    await render(<TrailerItem {...props} />);
    expect(screen.queryByTestId('paused-mute')).toBeNull();
    await screen.rerender(<TrailerItem {...props} userPaused />);
    expect(screen.getByTestId('paused-mute')).toBeTruthy();
  });

  test('tapping it toggles the sound and keeps the trailer paused', async () => {
    await render(<TrailerItem {...props} userPaused />);
    await fireEvent.press(screen.getByTestId('paused-mute'));
    await wait(500);
    expect(props.onToggleMute).toHaveBeenCalledTimes(1);
    expect(props.onTogglePause).not.toHaveBeenCalled();
  });

  const doubleTap = async () => {
    await fireEvent.press(screen.getByTestId('trailer-item'));
    await wait(100);
    await fireEvent.press(screen.getByTestId('trailer-item'));
    await wait(500);
  };
  // A likes API that remembers, so the heart can be seen filling.
  function StatefulLikes({ initial = false, children }: { initial?: boolean; children: React.ReactNode }) {
    const [liked, setLiked] = React.useState(initial);
    const api = React.useMemo(() => ({ isLiked: () => liked, count: (x: { likes?: number }) => x.likes ?? 0, toggle: () => setLiked((v) => !v) }), [liked]);
    return <LikesContext.Provider value={api}>{children}</LikesContext.Provider>;
  }
  const Count = () => <Text testID="cart-count">{String(useCart().count)}</Text>;

  test('double tap likes', async () => {
    await render(<StatefulLikes><TrailerItem {...props} /><Count /></StatefulLikes>);
    expect(screen.queryByTestId('heart-burst')).toBeNull();
    expect(screen.getByLabelText(copy.like)).toBeTruthy();
    await doubleTap();
    expect(screen.getByLabelText(copy.unlike)).toBeTruthy();
    expect(screen.getByTestId('cart-count').props.children).toBe('0');
    expect(props.onTogglePause).not.toHaveBeenCalled();
    expect(props.onToggleMute).not.toHaveBeenCalled();
    expect(screen.getByTestId('heart-burst')).toBeTruthy();
  });
  test('double tap on a liked game keeps the like', async () => {
    await render(<StatefulLikes initial><TrailerItem {...props} /></StatefulLikes>);
    await doubleTap();
    expect(screen.getByLabelText(copy.unlike)).toBeTruthy();
    expect(screen.getByTestId('heart-burst')).toBeTruthy();
  });
  test('double tap in discover likes and marks interested', async () => {
    const saved: { current: ReturnType<typeof useSaved> | null } = { current: null };
    const Probe = () => { saved.current = useSaved(); return null; };
    await render(<StatefulLikes><TrailerItem {...props} discover onNotInterested={jest.fn()} /><Probe /></StatefulLikes>);
    await doubleTap();
    expect(screen.getByLabelText(copy.unlike)).toBeTruthy();
    expect(saved.current?.state.games[String(props.game.appid)]?.folders).toContain('interested');
  });
  test('a pending single tap is dropped when the item stops being active or unmounts', async () => {
    await render(<TrailerItem {...props} />);
    await fireEvent.press(screen.getByTestId('trailer-item'));
    await screen.rerender(<TrailerItem {...props} active={false} />);
    await wait(500);
    expect(props.onTogglePause).not.toHaveBeenCalled();
    await screen.rerender(<TrailerItem {...props} active />);
    await fireEvent.press(screen.getByTestId('trailer-item'));
    await screen.unmount();
    await wait(500);
    expect(props.onTogglePause).not.toHaveBeenCalled();
  });
  test('the overlay has a cart button that adds the game', async () => {
    await render(<><TrailerItem {...props} /><Count /></>);
    await fireEvent.press(screen.getByLabelText(copy.addToCart));
    expect(screen.getByTestId('cart-count').props.children).toBe('1');
  });
});
test('leaving the preload window releases the player', async () => {
  await render(<TrailerItem {...props} mounted active={false} />);
  const [player] = players;
  await screen.rerender(<TrailerItem {...props} mounted={false} active={false} />);
  expect(player.release).toHaveBeenCalled();
  expect(screen.queryByTestId('video-view')).toBeNull();
});
test('events from the outgoing player are not credited to the view that replaced it', async () => {
  const [a, b] = [catalog[0], catalog[1]];
  const tracker = new ViewTracker(() => 0);
  tracker.start(a.appid);
  await render(<TrailerItem {...props} game={a} tracker={tracker} mounted active />);
  const [playerA] = players;
  playerA.duration = 40;
  // The pager switches the tracker to B before React commits A's active={false}.
  tracker.finish();
  tracker.start(b.appid);
  await act(async () => { playerA.emit('timeUpdate', { currentTime: 39 }); playerA.emit('playToEnd'); emitStatus('error', playerA); });
  expect(tracker.finish()).toEqual({ appid: b.appid, stats: { dwellMs: 0, maxProgress: 0, endedCount: 0, errored: false } });
});
test('overlay shows the region price and the info button opens the game, without toggling the sound', async () => {
  const onSale = catalog.find((g) => g.groups.includes('sale'))!;
  await render(<TrailerItem {...props} game={onSale} />);
  expect(screen.getByText(onSale.name)).toBeTruthy();
  expect(screen.getByText(prices.prices[String(onSale.appid)].formatted)).toBeTruthy();
  expect(screen.getByText('-50%')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(copy.gameDetails));
  expect(props.onInfo).toHaveBeenCalledWith(onSale.appid);
  expect(props.onToggleMute).not.toHaveBeenCalled();
});

describe('fitting the screen', () => {
  test('far items show the whole cover over a blurred backdrop', async () => {
    await render(<TrailerItem {...props} mounted={false} active={false} />);
    const backdrop = screen.getByTestId('backdrop');
    expect(backdrop.props.contentFit).toBe('cover');
    expect(backdrop.props.blurRadius).toBeGreaterThan(0);
    expect(screen.getByTestId('thumbnail').props.contentFit).toBe('contain');
  });
  test('the video and its cover are shown whole, over the backdrop', async () => {
    await render(<TrailerItem {...props} mounted active />);
    expect(screen.getByTestId('backdrop')).toBeTruthy();
    expect(screen.getByTestId('video-view').props.contentFit).toBe('contain');
    expect(screen.getByTestId('thumbnail').props.contentFit).toBe('contain');
  });
});

describe('loading indicator', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const wait = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });

  test('a slow active trailer shows a spinner after 600 ms, until its first frame', async () => {
    await render(<TrailerItem {...props} mounted active />);
    await wait(500);
    expect(screen.queryByTestId('trailer-loading')).toBeNull();
    await wait(100);
    expect(screen.getByTestId('trailer-loading')).toBeTruthy();
    await fireEvent(screen.getByTestId('video-view'), 'firstFrameRender');
    expect(screen.queryByTestId('trailer-loading')).toBeNull();
  });
  test('a preloading neighbour never shows the spinner', async () => {
    await render(<TrailerItem {...props} mounted active={false} />);
    await wait(1000);
    expect(screen.queryByTestId('trailer-loading')).toBeNull();
  });
  test('a frame before 600 ms means no spinner at all', async () => {
    await render(<TrailerItem {...props} mounted active />);
    await fireEvent(screen.getByTestId('video-view'), 'firstFrameRender');
    await wait(1000);
    expect(screen.queryByTestId('trailer-loading')).toBeNull();
  });
  test('an error hides the spinner', async () => {
    await render(<TrailerItem {...props} mounted active />);
    await wait(600);
    await act(async () => emitStatus('error'));
    expect(screen.queryByTestId('trailer-loading')).toBeNull();
  });
});

describe('timeline and full screen', () => {
  const { videoViews } = expoVideo as unknown as typeof import('../__mocks__/expo-video');
  const touch = (x: number) => ({ nativeEvent: { locationX: x } });

  test('the rail has no full screen button', async () => {
    await render(<TrailerItem {...props} mounted active />);
    expect(screen.queryByLabelText(copy.fullScreen)).toBeNull();
  });

  test('the timeline follows the trailer, seeks on release and reports scrubbing', async () => {
    const onScrubbingChange = jest.fn();
    await render(<TrailerItem {...props} mounted active onScrubbingChange={onScrubbingChange} />);
    const [player] = players;
    player.duration = 100;
    await act(async () => player.emit('timeUpdate', { currentTime: 25 }));
    const bar = screen.getByTestId('timeline');
    await fireEvent(bar, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 200, height: 28 } } });
    expect(screen.getByTestId('timeline-fill').props.style).toEqual(expect.objectContaining({ width: '25%' }));
    await fireEvent(bar, 'responderGrant', touch(100));
    expect(onScrubbingChange).toHaveBeenLastCalledWith(true);
    await fireEvent(bar, 'responderRelease', touch(100));
    expect(player.currentTime).toBe(50);
    expect(onScrubbingChange).toHaveBeenLastCalledWith(false);
  });

  test('progress updates re-render the bar only, not the overlay', async () => {
    const overlay = jest.spyOn(overlayModule, 'GameOverlay');
    await render(<TrailerItem {...props} mounted active />);
    const [player] = players;
    player.duration = 100;
    await act(async () => player.emit('timeUpdate', { currentTime: 1 }));
    const before = overlay.mock.calls.length;
    for (const t of [2, 3, 4, 5]) await act(async () => player.emit('timeUpdate', { currentTime: t }));
    expect(screen.getByTestId('timeline-fill').props.style).toEqual(expect.objectContaining({ width: '5%' }));
    expect(overlay.mock.calls.length).toBe(before);
    overlay.mockRestore();
  });

  test('an inactive item shows no timeline', async () => {
    await render(<TrailerItem {...props} mounted active={false} />);
    expect(screen.queryByTestId('timeline')).toBeNull();
  });
});

describe('rotating to full screen', () => {
  // Jest's default platform is iOS; these tests cover the Android orientation-listener path.
  const defaultPlatform = Platform.OS;
  beforeEach(() => { Platform.OS = 'android'; });
  afterEach(() => { Platform.OS = defaultPlatform; });
  const { videoViews } = expoVideo as unknown as typeof import('../__mocks__/expo-video');
  const landscape = () => act(async () => emitOrientation(ScreenOrientation.Orientation.LANDSCAPE_LEFT));

  test('the playing active trailer enters full screen when the phone turns to landscape', async () => {
    await render(<TrailerItem {...props} />);
    expect(ScreenOrientation.unlockAsync).toHaveBeenCalled();
    await landscape();
    expect(videoViews[0].enterFullscreen).toHaveBeenCalledTimes(1);
  });

  test('with the rotate setting off, rotation does nothing', async () => {
    function SettingOff() {
      const { setRotateToFullscreen } = useSettings();
      return <Pressable testID="rotate-off" onPress={() => setRotateToFullscreen(false)} />;
    }
    await render(<><TrailerItem {...props} /><SettingOff /></>);
    expect(ScreenOrientation.unlockAsync).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('rotate-off'));
    expect(ScreenOrientation.lockAsync).toHaveBeenLastCalledWith(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    await landscape();
    expect(videoViews[0].enterFullscreen).not.toHaveBeenCalled();
  });

  test('on iOS with the rotate setting off nothing listens to the accelerometer', async () => {
    Platform.OS = 'ios';
    function SettingOff() {
      const { setRotateToFullscreen } = useSettings();
      return <Pressable testID="rotate-off" onPress={() => setRotateToFullscreen(false)} />;
    }
    await render(<><TrailerItem {...props} /><SettingOff /></>);
    expect(accelerometerListeners.size).toBe(1);
    await fireEvent.press(screen.getByTestId('rotate-off'));
    expect(accelerometerListeners.size).toBe(0);
    expect(ScreenOrientation.unlockAsync).not.toHaveBeenCalled();
  });

  test('a trailer that is not the active one never reacts to rotation', async () => {
    await render(<TrailerItem {...props} active={false} />);
    await landscape();
    expect(ScreenOrientation.unlockAsync).not.toHaveBeenCalled();
    expect(videoViews[0].enterFullscreen).not.toHaveBeenCalled();
  });

  test('paused: rotation does nothing', async () => {
    await render(<TrailerItem {...props} paused userPaused />);
    await landscape();
    expect(ScreenOrientation.unlockAsync).not.toHaveBeenCalled();
    expect(videoViews[0].enterFullscreen).not.toHaveBeenCalled();
  });

  test('with the hold menu open rotation does nothing', async () => {
    await render(<TrailerItem {...props} />);
    await fireEvent(screen.getByTestId('long-press-zone'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 772 } } });
    expect(ScreenOrientation.addOrientationChangeListener).toHaveBeenCalled();
    const g = createGestureController(getByGestureTestId('trailer-long-press'));
    await act(async () => { g.begin({ x: 200, y: 300 }); g.activate({ x: 200, y: 300 }); });
    await act(async () => g.end());
    expect(screen.getByText(copy.speed)).toBeTruthy();
    expect(ScreenOrientation.lockAsync).toHaveBeenLastCalledWith(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    await landscape();
    expect(videoViews[0].enterFullscreen).not.toHaveBeenCalled();
  });

  test.each([
    ['the username prompt', (open: boolean) => <UsernamePrompt visible={open} title="Name" isAvailable={async () => true} onSubmit={async () => {}} onCancel={() => {}} />],
    ['a text prompt', (open: boolean) => <TextPrompt visible={open} title="Name" onSubmit={() => {}} onCancel={() => {}} />],
    ['the folder sheet', (open: boolean) => <FolderSheet game={open ? catalog[0] : null} onClose={() => {}} />],
  ])('with %s open rotation does nothing and portrait stays locked; closing it brings rotation back', async (_name, overlay) => {
    const ui = (open: boolean) => <><TrailerItem {...props} />{overlay(open)}</>;
    await render(ui(false));
    expect(ScreenOrientation.unlockAsync).toHaveBeenCalledTimes(1);
    await screen.rerender(ui(true));
    expect(ScreenOrientation.lockAsync).toHaveBeenLastCalledWith(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    await landscape();
    expect(videoViews[0].enterFullscreen).not.toHaveBeenCalled();
    (ScreenOrientation.unlockAsync as jest.Mock).mockClear();
    await screen.rerender(ui(false));
    expect(ScreenOrientation.unlockAsync).toHaveBeenCalledTimes(1);
    await landscape();
    expect(videoViews[0].enterFullscreen).toHaveBeenCalledTimes(1);
  });

  test('a trailer that failed to load never reacts to rotation', async () => {
    await render(<TrailerItem {...props} />);
    await act(async () => emitStatus('error'));
    expect(ScreenOrientation.lockAsync).toHaveBeenLastCalledWith(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    await landscape();
    expect(videoViews).toHaveLength(0);
  });

  test('zoomed in, rotation does nothing', async () => {
    await render(<TrailerItem {...props} />);
    await fireEvent(screen.getByTestId('long-press-zone'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 772 } } });
    const g = createGestureController(getByGestureTestId('trailer-pinch'));
    await act(async () => { g.begin(); g.activate(); g.update({ scale: 2 }); });
    expect(ScreenOrientation.lockAsync).toHaveBeenLastCalledWith(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    await landscape();
    expect(videoViews[0].enterFullscreen).not.toHaveBeenCalled();
  });

  test('leaving full screen while still sideways locks portrait and does not enter full screen again', async () => {
    await render(<TrailerItem {...props} />);
    await landscape();
    expect(videoViews[0].enterFullscreen).toHaveBeenCalledTimes(1);
    await fireEvent(screen.getByTestId('video-view'), 'fullscreenEnter');
    (ScreenOrientation.lockAsync as jest.Mock).mockClear();
    await fireEvent(screen.getByTestId('video-view'), 'fullscreenExit');
    expect(ScreenOrientation.lockAsync).toHaveBeenCalledWith(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    await landscape();
    expect(videoViews[0].enterFullscreen).toHaveBeenCalledTimes(1);
  });
});
