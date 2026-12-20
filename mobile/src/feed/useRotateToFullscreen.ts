import * as ScreenOrientation from 'expo-screen-orientation';
import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { useSideways } from './useSideways';

const lockPortrait = () => ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});

/**
 * While `enabled` the phone may rotate, and turning it to landscape calls `enterFullscreen`. Otherwise (and on web)
 * the screen stays locked in portrait, so a menu, a pause or a zoom never rotates the interface.
 *
 * Returns `onFullscreenExit`: leaving full screen locks portrait again and keeps it locked, even if the phone is still
 * held sideways, until `enabled` changes or the phone reports portrait.
 *
 * On iOS the interface never rotates (iOS would turn the whole app before reporting it): it stays locked in portrait and
 * the accelerometer decides when the phone is sideways. Leaving full screen while still sideways holds until the sensor
 * reads upright.
 */
export function useRotateToFullscreen(enabled: boolean, enterFullscreen: () => void): { onFullscreenExit(): void } {
  const enterRef = useRef(enterFullscreen);
  enterRef.current = enterFullscreen;
  // Set on leaving full screen; the effect below owns the unlock, so it is reached through this handle.
  const exited = useRef<(() => void) | null>(null);
  const ios = Platform.OS === 'ios';
  const iosHeld = useRef(false);
  const iosSideways = useRef(false);
  useEffect(() => {
    if (!ios || !enabled) return;
    iosHeld.current = false;
    iosSideways.current = false;
    void lockPortrait();
    exited.current = () => { if (iosSideways.current) iosHeld.current = true; };
    return () => { exited.current = null; };
  }, [ios, enabled]);
  useSideways(ios && enabled, (state) => {
    iosSideways.current = state === 'sideways';
    if (state === 'sideways') {
      if (!iosHeld.current) enterRef.current();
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
  const onFullscreenExit = useCallback(() => { exited.current?.(); }, []);
  return { onFullscreenExit };
}
