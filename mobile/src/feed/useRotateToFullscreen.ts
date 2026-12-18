import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/**
 * While `enabled` the phone may rotate, and turning it to landscape calls `enterFullscreen`. Otherwise (and on web)
 * the screen stays locked in portrait, so a menu, a pause or a zoom never rotates the interface.
 */
export function useRotateToFullscreen(enabled: boolean, enterFullscreen: () => void): void {
  const enterRef = useRef(enterFullscreen);
  enterRef.current = enterFullscreen;
  useEffect(() => {
    if (Platform.OS === 'web' || !enabled) return;
    ScreenOrientation.unlockAsync().catch(() => {});
    const subscription = ScreenOrientation.addOrientationChangeListener(({ orientationInfo }) => {
      const { orientation } = orientationInfo;
      if (orientation === ScreenOrientation.Orientation.LANDSCAPE_LEFT || orientation === ScreenOrientation.Orientation.LANDSCAPE_RIGHT) {
        enterRef.current();
      }
    });
    return () => {
      ScreenOrientation.removeOrientationChangeListener(subscription);
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, [enabled]);
}
