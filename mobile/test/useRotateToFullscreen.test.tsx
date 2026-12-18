import { renderHook } from '@testing-library/react-native';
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
