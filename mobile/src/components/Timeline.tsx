import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { black, colors, white } from '../theme';

/** Height of the touch area; other gestures keep out of it. */
export const TIMELINE_HEIGHT = 28;

/** 42 -> '0:42', 90 -> '1:30'. */
export function formatTime(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

interface Props {
  current: number;
  duration: number;
  /** Called once, on release, with the chosen second. Never called while the duration is unknown. */
  onSeek(seconds: number): void;
  /** True from the first touch until release, so the parent can lock the list. */
  onScrubbingChange?(scrubbing: boolean): void;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * Thin progress bar; grows while touched, shows "current / duration" and seeks on release.
 * It claims the touch (and refuses to give it up) so the pager and the tap detector never see a scrub.
 */
export function Timeline({ current, duration, onSeek, onScrubbingChange }: Props) {
  const known = duration > 0;
  const [width, setWidth] = useState(0);
  const [scrub, setScrub] = useState<number | null>(null);
  const live = useRef({ scrub: null as number | null, width, duration, onSeek, onScrubbingChange });
  live.current = { ...live.current, width, duration, onSeek, onScrubbingChange };

  // Unmounting mid-drag (e.g. the trailer failed) must not leave the parent's list locked.
  useEffect(() => () => { if (live.current.scrub !== null) live.current.onScrubbingChange?.(false); }, []);

  const fractionAt = (e: GestureResponderEvent) => {
    const w = live.current.width;
    return w > 0 ? clamp01(e.nativeEvent.locationX / w) : 0;
  };
  const move = (e: GestureResponderEvent) => {
    const f = fractionAt(e);
    live.current.scrub = f;
    setScrub(f);
  };
  const end = () => {
    live.current.scrub = null;
    setScrub(null);
    live.current.onScrubbingChange?.(false);
  };

  const fraction = scrub ?? (known ? clamp01(current / duration) : 0);
  const shownTime = scrub !== null ? scrub * duration : current;
  return (
    <View
      testID="timeline"
      style={styles.hit}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => known}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => { if (!live.current.duration) return; move(e); live.current.onScrubbingChange?.(true); }}
      onResponderMove={(e) => { if (live.current.scrub !== null) move(e); }}
      onResponderRelease={(e) => {
        if (live.current.scrub === null) return;
        const f = fractionAt(e);
        end();
        live.current.onSeek(f * live.current.duration);
      }}
      onResponderTerminate={() => { if (live.current.scrub !== null) end(); }}
    >
      {scrub !== null && (
        <Text style={styles.label} pointerEvents="none">{`${formatTime(shownTime)} / ${formatTime(duration)}`}</Text>
      )}
      <View style={[styles.track, scrub !== null && styles.trackActive]} pointerEvents="none">
        <View testID="timeline-fill" style={{ ...styles.fill, width: `${fraction * 100}%` }} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // A tall hit area around a thin bar: easy to grab with a thumb.
  hit: { width: '100%', height: TIMELINE_HEIGHT, justifyContent: 'flex-end' },
  label: {
    position: 'absolute', alignSelf: 'center', bottom: 14, color: colors.white, fontSize: 13, fontWeight: '600',
    textShadowColor: black(0.7), textShadowRadius: 3,
  },
  track: { height: 3, backgroundColor: white(0.3) },
  trackActive: { height: 8 },
  fill: { height: '100%', backgroundColor: colors.accent },
});
