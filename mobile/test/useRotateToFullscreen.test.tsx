import { act, renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as ExpoSensors from 'expo-sensors';
import { useRotateToFullscreen } from '../src/feed/useRotateToFullscreen';

// expo-screen-orientation resolves to mobile/__mocks__/expo-screen-orientation.ts automatically.
const { emitOrientation, resetOrientation, listeners } = ScreenOrientation as unknown as typeof import('../__mocks__/expo-screen-orientation');
const { Orientation, OrientationLock } = ScreenOrientation;

const { emitAccelerometer, resetAccelerometer, accelerometerListeners, Accelerometer } = ExpoSensors as unknown as typeof import('../__mocks__/expo-sensors');

// Jest's default platform is iOS; the orientation-listener path below is the Android one.
const defaultPlatform = Platform.OS;
beforeEach(() => { resetOrientation(); resetAccelerometer(); Platform.OS = 'android'; });
afterEach(() => { Platform.OS = defaultPlatform; jest.useRealTimers(); });

test('enabled unlocks and rotating to landscape enters full screen', async () => {
  const enter = jest.fn();
  await renderHook(() => useRotateToFullscreen(true, enter));
  expect(ScreenOrientation.unlockAsync).toHaveBeenCalledTimes(1);
  emitOrientation(Orientation.PORTRAIT_UP);
  expect(enter).not.toHaveBeenCalled();
  emitOrientation(Orientation.LANDSCAPE_LEFT);
  expect(enter).toHaveBeenCalledTimes(1);
  emitOrientation(Orientation.LANDSCAPE_RIGHT);
  expect(enter).toHaveBeenCalledTimes(2);
});

test('disabled keeps portrait locked and ignores rotation', async () => {
  const enter = jest.fn();
  await renderHook(() => useRotateToFullscreen(false, enter));
  expect(ScreenOrientation.unlockAsync).not.toHaveBeenCalled();
  expect(listeners.size).toBe(0);
  emitOrientation(Orientation.LANDSCAPE_LEFT);
  expect(enter).not.toHaveBeenCalled();
});

test('disabling locks portrait again', async () => {
  const enter = jest.fn();
  const { rerender, unmount } = await renderHook((enabled: boolean) => useRotateToFullscreen(enabled, enter), { initialProps: true });
  expect(listeners.size).toBe(1);
  await rerender(false);
  expect(listeners.size).toBe(0);
  expect(ScreenOrientation.lockAsync).toHaveBeenLastCalledWith(OrientationLock.PORTRAIT_UP);
  emitOrientation(Orientation.LANDSCAPE_LEFT);
  expect(enter).not.toHaveBeenCalled();
  await rerender(true);
  (ScreenOrientation.lockAsync as jest.Mock).mockClear();
  await unmount();
  expect(listeners.size).toBe(0);
  expect(ScreenOrientation.lockAsync).toHaveBeenCalledWith(OrientationLock.PORTRAIT_UP);
});

test('always calls the latest enterFullscreen', async () => {
  const first = jest.fn();
  const second = jest.fn();
  const { rerender } = await renderHook((fn: () => void) => useRotateToFullscreen(true, fn), { initialProps: first });
  await rerender(second);
  emitOrientation(Orientation.LANDSCAPE_LEFT);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});

test('does nothing on web', async () => {
  const original = Platform.OS;
  Platform.OS = 'web';
  try {
    const enter = jest.fn();
    await renderHook(() => useRotateToFullscreen(true, enter));
    expect(ScreenOrientation.unlockAsync).not.toHaveBeenCalled();
    expect(ScreenOrientation.addOrientationChangeListener).not.toHaveBeenCalled();
    emitOrientation(Orientation.LANDSCAPE_LEFT);
    expect(enter).not.toHaveBeenCalled();
  } finally {
    Platform.OS = original;
  }
});

describe('leaving full screen', () => {
  const setup = async () => {
    const enter = jest.fn();
    const view = await renderHook((enabled: boolean) => useRotateToFullscreen(enabled, enter), { initialProps: true });
    return { enter, view };
  };
  const exit = (view: { result: { current: { onFullscreenExit(): void } } }) => act(async () => { view.result.current.onFullscreenExit(); });

  test('locks portrait and keeps ignoring landscape until the phone is upright', async () => {
    const { enter, view } = await setup();
    await act(async () => emitOrientation(Orientation.LANDSCAPE_LEFT));
    expect(enter).toHaveBeenCalledTimes(1);
    (ScreenOrientation.lockAsync as jest.Mock).mockClear();
    (ScreenOrientation.unlockAsync as jest.Mock).mockClear();
    await exit(view);
    expect(ScreenOrientation.lockAsync).toHaveBeenCalledWith(OrientationLock.PORTRAIT_UP);
    await act(async () => emitOrientation(Orientation.LANDSCAPE_RIGHT));
    expect(enter).toHaveBeenCalledTimes(1);
    expect(ScreenOrientation.unlockAsync).not.toHaveBeenCalled();
    // The upright phone releases the hold: it may rotate again.
    await act(async () => emitOrientation(Orientation.PORTRAIT_UP));
    expect(ScreenOrientation.unlockAsync).toHaveBeenCalledTimes(1);
    await act(async () => emitOrientation(Orientation.LANDSCAPE_LEFT));
    expect(enter).toHaveBeenCalledTimes(2);
  });

  test('the portrait the lock itself produces does not release the hold', async () => {
    let finishLock!: () => void;
    const { enter, view } = await setup();
    await act(async () => emitOrientation(Orientation.LANDSCAPE_LEFT));
    (ScreenOrientation.unlockAsync as jest.Mock).mockClear();
    (ScreenOrientation.lockAsync as jest.Mock).mockImplementationOnce(() => new Promise<void>((r) => { finishLock = r; }));
    await exit(view);
    await act(async () => emitOrientation(Orientation.PORTRAIT_UP));
    expect(ScreenOrientation.unlockAsync).not.toHaveBeenCalled();
    await act(async () => { finishLock(); });
    await act(async () => emitOrientation(Orientation.LANDSCAPE_LEFT));
    expect(enter).toHaveBeenCalledTimes(1);
  });

  test('enabling again after a pause lets it rotate', async () => {
    const { enter, view } = await setup();
    await act(async () => emitOrientation(Orientation.LANDSCAPE_LEFT));
    await exit(view);
    await view.rerender(false);
    await view.rerender(true);
    expect(ScreenOrientation.unlockAsync).toHaveBeenCalled();
    await act(async () => emitOrientation(Orientation.LANDSCAPE_LEFT));
    expect(enter).toHaveBeenCalledTimes(2);
  });

  test('left from the menu with the phone upright there is nothing to hold', async () => {
    const { enter, view } = await setup();
    (ScreenOrientation.lockAsync as jest.Mock).mockClear();
    await exit(view);
    expect(ScreenOrientation.lockAsync).not.toHaveBeenCalled();
    await act(async () => emitOrientation(Orientation.LANDSCAPE_LEFT));
    expect(enter).toHaveBeenCalledTimes(1);
  });

  test('does nothing when disabled', async () => {
    const enter = jest.fn();
    const view = await renderHook(() => useRotateToFullscreen(false, enter));
    await act(async () => { view.result.current.onFullscreenExit(); });
    expect(ScreenOrientation.lockAsync).not.toHaveBeenCalled();
  });
});

describe('on iOS', () => {
  beforeEach(() => { Platform.OS = 'ios'; jest.useFakeTimers(); });
  const sideways = () => act(async () => { emitAccelerometer(0.95, 0.1); jest.advanceTimersByTime(500); });
  const upright = () => act(async () => emitAccelerometer(0, 0.98));

  test('ios never unlocks the screen', async () => {
    const enter = jest.fn();
    const view = await renderHook((enabled: boolean) => useRotateToFullscreen(enabled, enter), { initialProps: true });
    expect(ScreenOrientation.lockAsync).toHaveBeenCalledWith(OrientationLock.PORTRAIT_UP);
    await sideways();
    await view.rerender(false);
    await view.rerender(true);
    await view.unmount();
    expect(ScreenOrientation.unlockAsync).not.toHaveBeenCalled();
    expect(ScreenOrientation.addOrientationChangeListener).not.toHaveBeenCalled();
  });

  test('ios sideways enters full screen once', async () => {
    const enter = jest.fn();
    await renderHook(() => useRotateToFullscreen(true, enter));
    expect(Accelerometer.setUpdateInterval).toHaveBeenCalledWith(100);
    await act(async () => { emitAccelerometer(0.95, 0.1); jest.advanceTimersByTime(300); });
    expect(enter).not.toHaveBeenCalled();
    await act(async () => { emitAccelerometer(-0.95, 0.2); jest.advanceTimersByTime(200); });
    expect(enter).toHaveBeenCalledTimes(1);
    await act(async () => { emitAccelerometer(0.9, 0.1); jest.advanceTimersByTime(2000); });
    expect(enter).toHaveBeenCalledTimes(1);
  });

  test('ios: after leaving full screen sideways, waits for upright before entering again', async () => {
    const enter = jest.fn();
    const view = await renderHook(() => useRotateToFullscreen(true, enter));
    await sideways();
    expect(enter).toHaveBeenCalledTimes(1);
    await act(async () => { view.result.current.onFullscreenExit(); });
    await upright();
    await sideways();
    expect(enter).toHaveBeenCalledTimes(2);
    // Leaving again while sideways: still sideways readings do not reopen it.
    await act(async () => { view.result.current.onFullscreenExit(); });
    await act(async () => { emitAccelerometer(0.9, 0.2); jest.advanceTimersByTime(3000); });
    expect(enter).toHaveBeenCalledTimes(2);
    await upright();
    await sideways();
    expect(enter).toHaveBeenCalledTimes(3);
  });

  test('ios: leaving full screen with the phone upright holds nothing', async () => {
    const enter = jest.fn();
    const view = await renderHook(() => useRotateToFullscreen(true, enter));
    await act(async () => { view.result.current.onFullscreenExit(); });
    await sideways();
    expect(enter).toHaveBeenCalledTimes(1);
  });

  test('ios: the hold survives toggling enabled, and only an upright reading releases it', async () => {
    const enter = jest.fn();
    const view = await renderHook((enabled: boolean) => useRotateToFullscreen(enabled, enter), { initialProps: true });
    await sideways();
    await act(async () => { view.result.current.onFullscreenExit(); });
    await view.rerender(false);
    await view.rerender(true);
    await sideways();
    expect(enter).toHaveBeenCalledTimes(1);
    await upright();
    await sideways();
    expect(enter).toHaveBeenCalledTimes(2);
  });

  test('ios: leaving full screen while disabled still holds; an upright reading after enabling releases it', async () => {
    const enter = jest.fn();
    const view = await renderHook((enabled: boolean) => useRotateToFullscreen(enabled, enter), { initialProps: true });
    await sideways();
    await view.rerender(false);
    await act(async () => { view.result.current.onFullscreenExit(); });
    await view.rerender(true);
    await sideways();
    expect(enter).toHaveBeenCalledTimes(1);
    await upright();
    await sideways();
    expect(enter).toHaveBeenCalledTimes(2);
  });

  test('ios: held while disabled, phone turned upright meanwhile, the first reading after enabling releases the hold', async () => {
    const enter = jest.fn();
    const view = await renderHook((enabled: boolean) => useRotateToFullscreen(enabled, enter), { initialProps: true });
    await sideways();
    await act(async () => { view.result.current.onFullscreenExit(); });
    await view.rerender(false);
    await view.rerender(true);
    await upright();
    await sideways();
    expect(enter).toHaveBeenCalledTimes(2);
  });

  test('ios: full screen opened from the menu is not entered again when the phone turns sideways', async () => {
    const enter = jest.fn();
    const view = await renderHook(() => useRotateToFullscreen(true, enter));
    await act(async () => { view.result.current.onFullscreenEnter(); });
    await sideways();
    expect(enter).not.toHaveBeenCalled();
    await act(async () => { view.result.current.onFullscreenExit(); });
    await upright();
    await sideways();
    expect(enter).toHaveBeenCalledTimes(1);
  });

  test('ios: sideways, enter, upright (auto exit), exit, sideways enters again', async () => {
    const enter = jest.fn();
    const view = await renderHook(() => useRotateToFullscreen(true, enter));
    await sideways();
    expect(enter).toHaveBeenCalledTimes(1);
    await upright();
    await act(async () => { view.result.current.onFullscreenExit(); });
    await sideways();
    expect(enter).toHaveBeenCalledTimes(2);
  });

  test('ios: a requested full screen that never reports entering does not block the next sideways', async () => {
    const enter = jest.fn();
    await renderHook(() => useRotateToFullscreen(true, enter));
    await sideways();
    expect(enter).toHaveBeenCalledTimes(1);
    await upright();
    await sideways();
    expect(enter).toHaveBeenCalledTimes(2);
  });

  test('ios: changing the item forgets a full screen that never reported leaving', async () => {
    const enter = jest.fn();
    const view = await renderHook((key: number) => useRotateToFullscreen(true, enter, key), { initialProps: 1 });
    await act(async () => { view.result.current.onFullscreenEnter(); });
    await view.rerender(2);
    await sideways();
    expect(enter).toHaveBeenCalledTimes(1);
  });

  test('ios: changing the item keeps the hold until upright', async () => {
    const enter = jest.fn();
    const view = await renderHook((key: number) => useRotateToFullscreen(true, enter, key), { initialProps: 1 });
    await sideways();
    await act(async () => { view.result.current.onFullscreenExit(); });
    await view.rerender(2);
    await sideways();
    expect(enter).toHaveBeenCalledTimes(1);
  });

  test('disabled on ios does not listen to the sensor', async () => {
    const enter = jest.fn();
    await renderHook(() => useRotateToFullscreen(false, enter));
    expect(Accelerometer.addListener).not.toHaveBeenCalled();
    expect(accelerometerListeners.size).toBe(0);
    expect(ScreenOrientation.lockAsync).not.toHaveBeenCalled();
    await sideways();
    expect(enter).not.toHaveBeenCalled();
  });
});
