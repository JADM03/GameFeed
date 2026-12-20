import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import type { ViewTracker } from '../feed/viewTracker';
import { recordFirstFrame } from '../perf/metrics';

interface Props {
  appid: number;
  source: string;
  thumbnail: string;
  active: boolean;
  paused: boolean;
  muted: boolean;
  rate: number;
  tracker: ViewTracker;
  onError(): void;
  /** Reported only while active: on every time update, after a seek and when the duration becomes known. */
  onProgress?(current: number, duration: number): void;
  /** Full screen was left (by the button, by rotating back or by the system). */
  onFullscreenLeft?(): void;
  /** Full screen was entered (by the menu, by rotating or by the system). */
  onFullscreenEntered?(): void;
}

export interface TrailerPlayerHandle {
  seek(seconds: number): void;
  enterFullscreen(): Promise<void>;
}

// Landscape in full screen; turning the phone back to portrait leaves it (the app itself stays portrait).
const FULLSCREEN_OPTIONS = { enable: true, orientation: 'landscape', autoExitOnRotate: true } as const;

/**
 * One player per mounted item (active ± 1). Neighbours load and render their first frame while
 * paused, so swiping to them starts almost instantly; unmounting releases the native player.
 */
export const TrailerPlayer = forwardRef<TrailerPlayerHandle, Props>(function TrailerPlayer({ appid, source, thumbnail, active, paused, muted, rate, tracker, onError, onProgress, onFullscreenLeft, onFullscreenEntered }, ref) {
  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
    p.muted = muted;
    p.playbackRate = rate;
    p.timeUpdateEventInterval = 0.25;
  });
  const [frameShown, setFrameShown] = useState(false);
  const [errored, setErrored] = useState(false);

  const live = useRef({ active, paused, rate, tracker, onError, onProgress, onFullscreenLeft, onFullscreenEntered });
  live.current = { active, paused, rate, tracker, onError, onProgress, onFullscreenLeft, onFullscreenEntered };
  const videoRef = useRef<VideoView>(null);
  // Second at which full screen was entered: native exit can hand the player back reset to the start.
  const enteredAt = useRef(0);
  const report = (current: number = player.currentTime) => {
    if (live.current.active) live.current.onProgress?.(current, player.duration);
  };
  const reportRef = useRef(report);
  reportRef.current = report;

  useImperativeHandle(ref, () => ({
    seek(seconds: number) {
      if (!(player.duration > 0)) return;
      const to = Math.min(Math.max(seconds, 0), player.duration);
      player.currentTime = to;
      reportRef.current(to);
    },
    enterFullscreen: async () => { await videoRef.current?.enterFullscreen(); },
  }), [player]);

  const onFullscreenEnter = () => { enteredAt.current = player.currentTime; live.current.onFullscreenEntered?.(); };
  // Only a reset (back near 0 while we entered later) is undone; real progress made in full screen is kept.
  const onFullscreenExit = () => {
    // The native speed menu changes the player's own rate; the session speed wins. Setting a rate can start
    // playback on iOS, so play/pause is applied after it.
    player.playbackRate = live.current.rate;
    if (player.currentTime < 1 && enteredAt.current > 1) player.currentTime = enteredAt.current;
    if (live.current.active && !live.current.paused) player.play();
    else player.pause();
    live.current.onFullscreenLeft?.();
  };
  // `active` lags one commit behind the pager, which switches the tracker to the next game
  // synchronously; checking the measured appid keeps late events off the new view.
  const measuring = () => live.current.active && live.current.tracker.currentAppid === appid;
  const measuringRef = useRef(measuring);
  measuringRef.current = measuring;

  useEffect(() => {
    const subs = [
      player.addListener('timeUpdate', ({ currentTime }) => {
        reportRef.current(currentTime);
        if (measuringRef.current() && player.duration > 0) live.current.tracker.progress(currentTime / player.duration);
      }),
      // Emitted on every loop as well (loop = true), which is what counts replays.
      player.addListener('playToEnd', () => {
        if (measuringRef.current()) live.current.tracker.ended();
      }),
      player.addListener('statusChange', ({ status }) => {
        if (status === 'error') { setErrored(true); live.current.onError(); }
        if (status === 'readyToPlay') reportRef.current();
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [player]);

  useEffect(() => { player.muted = muted; }, [player, muted]);
  useEffect(() => {
    player.playbackRate = rate;
    // On iOS a non-zero rate starts playback: a paused player (neighbour, hidden tab, user pause) must stay paused.
    if (!(live.current.active && !live.current.paused)) player.pause();
  }, [player, rate]);

  const wasActive = useRef(false);
  useEffect(() => {
    if (active && !paused) player.play();
    else player.pause();
    // Coming back to a trailer starts it over, like the rest of the feed.
    if (wasActive.current && !active) player.currentTime = 0;
    wasActive.current = active;
    if (active) reportRef.current();
  }, [player, active, paused]);

  // First-frame metric: time from becoming active to the first rendered frame; 0 if preloading
  // already rendered it. Recorded once per player.
  const activatedAt = useRef<number | null>(null);
  const firstFrame = useRef<'pending' | 'rendered' | 'recorded'>('pending');
  useEffect(() => {
    if (!active) return;
    activatedAt.current = Date.now();
    if (firstFrame.current === 'rendered') {
      firstFrame.current = 'recorded';
      recordFirstFrame(appid, 0);
    }
  }, [active, appid]);

  const onFirstFrameRender = () => {
    setFrameShown(true);
    if (firstFrame.current !== 'pending') return;
    if (activatedAt.current === null) { firstFrame.current = 'rendered'; return; }
    firstFrame.current = 'recorded';
    recordFirstFrame(appid, Date.now() - activatedAt.current);
  };

  // A trailer that is slow to start reads as loading, not broken: spinner after a short delay.
  const [slow, setSlow] = useState(false);
  const waiting = active && !frameShown && !errored;
  useEffect(() => {
    if (!waiting) { setSlow(false); return; }
    const timer = setTimeout(() => setSlow(true), LOADING_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  return (
    <>
      <VideoView
        testID="video-view"
        style={StyleSheet.absoluteFill}
        ref={videoRef}
        player={player}
        nativeControls={false}
        fullscreenOptions={FULLSCREEN_OPTIONS}
        onFullscreenEnter={onFullscreenEnter}
        onFullscreenExit={onFullscreenExit}
        // A SurfaceView ignores the opacity of the hidden tab; a TextureView is hidden with it.
        surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
        contentFit="contain"
        onFirstFrameRender={onFirstFrameRender}
      />
      {/* The cover stays on top until a frame is on screen, so there is never a black flash. */}
      {!frameShown && (
        <Image testID="thumbnail" source={{ uri: thumbnail }} style={StyleSheet.absoluteFill} contentFit="contain" transition={0} />
      )}
      {waiting && slow && (
        <View testID="trailer-loading" style={styles.loading}>
          <ActivityIndicator color="#fff" />
        </View>
      )}
    </>
  );
});

const LOADING_DELAY_MS = 600;

const styles = StyleSheet.create({
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
});
