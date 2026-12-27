import * as ScreenOrientation from 'expo-screen-orientation';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useSideways } from './useSideways';

const lockPortrait = () => ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});

/**
 * While `enabled` the phone may rotate, and turning it to landscape calls `enterFullscreen`. Otherwise (and on web)
 * the screen stays locked in portrait, so a menu, a pause or a zoom never rotates the interface.
 *
 * `itemKey` identifies the item the hook serves; a new key forgets that full screen was open.
 *
 * Returns `onFullscreenExit`: leaving full screen locks portrait again and keeps it locked, even if the phone is still
 * held sideways, until `enabled` changes or the phone reports portrait.
 *
 * On iOS the interface never rotates (iOS would turn the whole app before reporting it): it stays locked in portrait and
 * the accelerometer decides when the phone is sideways. Leaving full screen while still sideways holds until the sensor
 * reads upright.
 */
export function useRotateToFullscreen(
  enabled: boolean, enterFullscreen: () => void, itemKey?: string | number,
): { onFullscreenEnter(): void; onFullscreenExit(): void } {
  const enterRef = useRef(enterFullscreen);
  enterRef.current = enterFullscreen;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  // Set on leaving full screen; the effect below owns the unlock, so it is reached through this handle.
  const exited = useRef<(() => void) | null>(null);
  const ios = Platform.OS === 'ios';
  // Full screen was left while sideways: stays held until the sensor reads upright. Survives `enabled` toggling.
  const iosHeld = useRef(false);
  const iosSideways = useRef(false);
  const iosFullscreen = useRef(false);
  // A recycled cell shows another game: its full screen state is not this one's. The hold stays (the phone is still
  // sideways and needs an upright reading).
  useEffect(() => () => { iosFullscreen.current = false; }, [itemKey]);
  useEffect(() => {
    if (ios && enabled) void lockPortrait();
  }, [ios, enabled]);
  useSideways(ios && enabled, (state) => {
    iosSideways.current = state === 'sideways';
    if (state === 'sideways') {
      // `iosFullscreen` is set only by the native enter event; 'sideways' is reported once per change, so no second
      // request can arrive while the first presentation animates.
      if (!iosHeld.current && !iosFullscreen.current) enterRef.current();
    } else {
      iosHeld.current = false;
    }
  });
  useEffect(() => {
    if (Platform.OS === 'web' || ios || !enabled) return;
    // `held`: full screen was left while sideways, so the screen stays locked. `settled`: the lock has been applied;
    // the portrait the lock itself produces is not the phone coming back upright.
    let held = false;
    let settled = false;
    let sideways = false;
    ScreenOrientation.unlockAsync().catch(() => {});
    const subscription = ScreenOrientation.addOrientationChangeListener(({ orientationInfo }) => {
      const { orientation } = orientationInfo;
      if (orientation === ScreenOrientation.Orientation.LANDSCAPE_LEFT || orientation === ScreenOrientation.Orientation.LANDSCAPE_RIGHT) {
        sideways = true;
        if (!held) enterRef.current();
      } else if (orientation === ScreenOrientation.Orientation.PORTRAIT_UP || orientation === ScreenOrientation.Orientation.PORTRAIT_DOWN) {
        sideways = false;
        if (held && settled) {
          held = false;
          ScreenOrientation.unlockAsync().catch(() => {});
        }
      }
    });
    exited.current = () => {
      // Opened from the menu with the phone upright: nothing was rotated, nothing to hold.
      if (!sideways) return;
      held = true;
      settled = false;
      void lockPortrait().then(() => { settled = true; });
    };
    return () => {
      exited.current = null;
      ScreenOrientation.removeOrientationChangeListener(subscription);
      void lockPortrait();
    };
  }, [enabled, ios]);
  const onFullscreenEnter = useCallback(() => { iosFullscreen.current = true; }, []);
  const onFullscreenExit = useCallback(() => {
    if (!ios) { exited.current?.(); return; }
    iosFullscreen.current = false;
    // Disabled, the sensor is not read: hold to be safe; the first upright reading after enabling releases it.
    if (iosSideways.current || !enabledRef.current) iosHeld.current = true;
  }, [ios]);
  return { onFullscreenEnter, onFullscreenExit };
}
