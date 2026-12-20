import { Accelerometer } from 'expo-sensors';
import { useEffect, useRef } from 'react';

export type SidewaysState = 'sideways' | 'upright';

const UPDATE_INTERVAL_MS = 100;
const SIDEWAYS_HOLD_MS = 500;
const SIDEWAYS_X = 0.75;
const SIDEWAYS_MAX_Y = 0.5;
const UPRIGHT_Y = 0.75;

/**
 * While `enabled`, reads the accelerometer and reports `'sideways'` once the phone has been on its side
 * (|x| ≥ 0.75 and |y| ≤ 0.5) for 500 ms without a break, and `'upright'` as soon as |y| ≥ 0.75. Only changes are
 * reported; the state starts as upright each time it is enabled. Disabling stops listening and drops a pending timer.
 */
export function useSideways(enabled: boolean, onChange: (state: SidewaysState) => void): void {
  const changeRef = useRef(onChange);
  changeRef.current = onChange;
  useEffect(() => {
    if (!enabled) return;
    let state: SidewaysState = 'upright';
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } };
    Accelerometer.setUpdateInterval(UPDATE_INTERVAL_MS);
    const subscription = Accelerometer.addListener(({ x, y }) => {
      if (Math.abs(y) >= UPRIGHT_Y) {
        cancel();
        if (state !== 'upright') { state = 'upright'; changeRef.current('upright'); }
      } else if (Math.abs(x) >= SIDEWAYS_X && Math.abs(y) <= SIDEWAYS_MAX_Y) {
        if (state === 'upright' && !timer) {
          timer = setTimeout(() => {
            timer = null;
            state = 'sideways';
            changeRef.current('sideways');
          }, SIDEWAYS_HOLD_MS);
        }
      } else {
        cancel();
      }
    });
    return () => {
      cancel();
      subscription.remove();
    };
  }, [enabled]);
}
