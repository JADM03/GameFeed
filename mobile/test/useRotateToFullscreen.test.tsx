import { act, renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useRotateToFullscreen } from '../src/feed/useRotateToFullscreen';

// expo-screen-orientation resolves to mobile/__mocks__/expo-screen-orientation.ts automatically.
const { emitOrientation, resetOrientation, listeners } = ScreenOrientation as unknown as typeof import('../__mocks__/expo-screen-orientation');
const { Orientation, OrientationLock } = ScreenOrientation;

beforeEach(() => resetOrientation());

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
