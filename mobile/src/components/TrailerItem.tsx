import type { CatalogGame, RegionPrices } from '@shared/catalog';
import { Image } from 'expo-image';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { pickSource, type Platform } from '../feed/eligibility';
import { useAnyOverlayOpen } from '../feed/overlays';
import { SPEEDS, usePlayback } from '../feed/PlaybackProvider';
import { createTapDetector } from '../feed/tap';
import { useFeedHeart } from '../feed/useFeedHeart';
import { useRotateToFullscreen } from '../feed/useRotateToFullscreen';
import type { ViewTracker } from '../feed/viewTracker';
import { clampPan, clampScale, SNAP_MS, ZOOM_ON } from '../feed/zoom';
import { formatSpeed } from '../format';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { black, colors } from '../theme';
import { ActionMenu, type MenuSpec } from './ActionMenu';
import { GameOverlay } from './GameOverlay';
import { HeartBurst } from './HeartBurst';
import { PausedControls } from './PausedControls';
import { ProgressTimeline, type ProgressTimelineHandle } from './ProgressTimeline';
import { TIMELINE_HEIGHT } from './Timeline';
import { TOP_BAR_HEIGHT } from './TopBar';
import { TrailerAccess } from './TrailerAccess';
import { TrailerPlayer, type TrailerPlayerHandle } from './TrailerPlayer';

export interface TrailerItemProps {
  game: CatalogGame;
  prices: RegionPrices;
  height: number;
  mounted: boolean;
  active: boolean;
  muted: boolean;
  paused: boolean;
  userPaused: boolean;
  onToggleMute(): void;
  onTogglePause(): void;
  onInfo(appid: number): void;
  /** Answer from the long-press menu; the side buttons (Discover) need it. */
  onNotInterested?(game: CatalogGame): void;
  /** The feed is Discover: the heart also marks «Interested». */
  discover?: boolean;
  /** The timeline is being dragged: the list must not scroll. */
  onScrubbingChange?(scrubbing: boolean): void;
  /** The video is zoomed in (above 1x): the list must not scroll. */
  onZoomChange?(zoomed: boolean): void;
  tracker: ViewTracker;
  platform: Platform;
}

function TrailerItemImpl({
  game, prices, height, mounted, active, muted, paused, userPaused, onToggleMute, onTogglePause, onInfo, onNotInterested,
  discover = false, onScrubbingChange, onZoomChange, tracker, platform,
}: TrailerItemProps) {
  const copy = useCopy();
  const heart = useFeedHeart(game, discover);
  const { settings } = useSettings();
  const { language } = settings;
  const insets = useSafeAreaInsets();
  const { speed, setSpeed } = usePlayback();
  const source = pickSource(game.trailer, platform);
  // Keyed by appid so a recycled cell never inherits another game's failure.
  const [failedId, setFailedId] = useState<number | null>(null);
  const failed = source === null || failedId === game.appid;

  // A failure is forgotten once the item leaves the preload window, so it gets another try later.
  useEffect(() => { if (!mounted) setFailedId(null); }, [mounted]);
  // Covers both an error while active and an item that had already failed while preloading.
  useEffect(() => {
    if (active && failed && tracker.currentAppid === game.appid) tracker.errored();
  }, [active, failed, tracker, game.appid]);

  const playerRef = useRef<TrailerPlayerHandle>(null);
  const progressRef = useRef<ProgressTimelineHandle>(null);
  // Progress belongs to the active trailer: a new game starts from an empty bar.
  useEffect(() => {
    if (active) return;
    progressRef.current?.reset();
  }, [active, game.appid]);
  const onProgress = useCallback((current: number, duration: number) => progressRef.current?.report(current, duration), []);
  const scrubbingRef = useRef(onScrubbingChange);
  scrubbingRef.current = onScrubbingChange;
  const onScrub = useCallback((scrubbing: boolean) => scrubbingRef.current?.(scrubbing), []);

  const [burst, setBurst] = useState(0);
  // The detector always calls the latest handlers, so it only has to be recreated per game.
  const handlers = useRef({ onTogglePause, addHeart: heart.add });
  handlers.current = { onTogglePause, addHeart: heart.add };
  const detector = useMemo(() => createTapDetector({
    onSingle: () => handlers.current.onTogglePause(),
    onDouble: () => { handlers.current.addHeart(); setBurst((n) => n + 1); },
    // A new game starts with a clean detector.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [game.appid]);
  // A pending single tap must not pause or resume after unmount or once the item is no longer active.
  useEffect(() => { if (!active) detector.cancel(); }, [active, detector]);
  useEffect(() => detector.cancel, [detector]);

  // Holding an edge plays at 2x; holding the centre opens the speed menu. A hold is not a tap.
  const [holding, setHolding] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [zoneWidth, setZoneWidth] = useState(0);
  const heldRef = useRef(false);
  const live = useRef({ zoneWidth });
  live.current.zoneWidth = zoneWidth;
  const canHold = active && mounted && !failed;
  // Another game became the active one while the finger was down (or the item lost its player).
  useEffect(() => { if (!canHold) { setHolding(false); setMenuOpen(false); } }, [canHold]);
  const longPress = useMemo(() => Gesture.LongPress()
    .withTestId('trailer-long-press')
    .enabled(canHold)
    .minDuration(LONG_PRESS_MS)
    .maxDistance(LONG_PRESS_SLOP)
    .runOnJS(true)
    .onBegin(() => { heldRef.current = false; })
    .onStart((e) => {
      const w = live.current.zoneWidth;
      if (w <= 0) return;
      heldRef.current = true;
      detector.cancel();
      if (e.x < w * EDGE || e.x > w * (1 - EDGE)) setHolding(true);
      else setMenuOpen(true);
    })
    // Runs on end, cancel and fail alike: the speed never stays at 2x.
    .onFinalize(() => setHolding(false)), [canHold, detector]);
  // Pinch zooms the video layer from 1x to 3x and one finger moves it while zoomed. The transform lives in shared
  // values (UI thread); JS only hears when the zoomed state changes. Zoomed hides the panel and is latched for the
  // whole gesture, so hovering around 1x never flickers: it is resolved when the fingers lift.
  const scale = useSharedValue(1);
  const panX = useSharedValue(0);
  const panY = useSharedValue(0);
  const baseScale = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const zoomedSv = useSharedValue(false);
  const boxW = useSharedValue(0);
  const boxH = useSharedValue(height);
  useEffect(() => { boxH.value = height; }, [boxH, height]);
  const [zoomed, setZoomed] = useState(false);
  const zoomedRef = useRef(false);
  const zoomCb = useRef(onZoomChange);
  zoomCb.current = onZoomChange;
  const setZoom = useCallback((on: boolean) => {
    if (zoomedRef.current === on) return;
    zoomedRef.current = on;
    setZoomed(on);
    zoomCb.current?.(on);
  }, []);
  const resetZoom = useCallback(() => {
    cancelAnimation(scale); cancelAnimation(panX); cancelAnimation(panY);
    scale.value = 1; panX.value = 0; panY.value = 0; zoomedSv.value = false;
    setZoom(false);
  }, [scale, panX, panY, zoomedSv, setZoom]);
  // The zoom belongs to the active game: it starts again at 1x for the next one.
  useEffect(() => { resetZoom(); }, [canHold, game.appid, resetZoom]);
  // A recycled or removed item must not leave the list locked.
  useEffect(() => () => { if (zoomedRef.current) zoomCb.current?.(false); }, []);
  // A touch that moves the picture is not a tap.
  const zoomTouched = useCallback(() => { heldRef.current = true; detector.cancel(); }, [detector]);
  const pinch = useMemo(() => Gesture.Pinch()
    .withTestId('trailer-pinch')
    .enabled(canHold)
    .onStart(() => {
      'worklet';
      cancelAnimation(scale);
      baseScale.value = scale.value;
      scheduleOnRN(zoomTouched);
    })
    .onUpdate((e) => {
      'worklet';
      const next = clampScale(baseScale.value * e.scale);
      scale.value = next;
      panX.value = clampPan(panX.value, next, 'x', boxW.value, boxH.value);
      panY.value = clampPan(panY.value, next, 'y', boxW.value, boxH.value);
      if (next > ZOOM_ON && !zoomedSv.value) {
        zoomedSv.value = true;
        scheduleOnRN(setZoom, true);
      }
    })
    // Letting go close to 1x goes back to it, animated, and brings the panel back.
    .onFinalize(() => {
      'worklet';
      if (scale.value > ZOOM_ON) return;
      scale.value = withTiming(1, { duration: SNAP_MS });
      panX.value = withTiming(0, { duration: SNAP_MS });
      panY.value = withTiming(0, { duration: SNAP_MS });
      zoomedSv.value = false;
      scheduleOnRN(setZoom, false);
    }), [canHold, scale, panX, panY, baseScale, boxW, boxH, zoomedSv, zoomTouched, setZoom]);
  const pan = useMemo(() => Gesture.Pan()
    .withTestId('trailer-pan')
    .enabled(canHold && zoomed)
    .maxPointers(1)
    .onStart(() => {
      'worklet';
      startX.value = panX.value;
      startY.value = panY.value;
      scheduleOnRN(zoomTouched);
    })
    .onUpdate((e) => {
      'worklet';
      panX.value = clampPan(startX.value + e.translationX, scale.value, 'x', boxW.value, boxH.value);
      panY.value = clampPan(startY.value + e.translationY, scale.value, 'y', boxW.value, boxH.value);
    }), [canHold, zoomed, scale, panX, panY, startX, startY, boxW, boxH, zoomTouched]);
  const gestures = useMemo(() => Gesture.Simultaneous(longPress, pinch, pan), [longPress, pinch, pan]);
  const zoomStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: panX.value }, { translateY: panY.value }, { scale: scale.value }],
  }));

  const onPress = useCallback(() => {
    if (heldRef.current) { heldRef.current = false; return; }
    detector.tap();
  }, [detector]);

  // Rotating the phone to landscape opens the same full screen as the hold menu, but only while the trailer plays.
  const enterFullscreen = useCallback(() => { void playerRef.current?.enterFullscreen(); }, []);
  const overlayOpen = useAnyOverlayOpen();
  const canRotate = active && mounted && !failed && !paused && !userPaused && !menuOpen && !zoomed && !overlayOpen;
  const { onFullscreenEnter, onFullscreenExit } =
    useRotateToFullscreen(canRotate && settings.rotateToFullscreen, enterFullscreen, game.appid);

  const menu = useMemo<MenuSpec | null>(() => menuOpen ? {
    title: copy.speed,
    actions: [
      ...SPEEDS.map((s) => ({
        label: s === 1 ? copy.normalSpeed : formatSpeed(s, language), checked: s === speed, onPress: () => setSpeed(s),
      })),
      { label: copy.fullScreen, onPress: enterFullscreen, afterDismiss: true },
      ...(onNotInterested ? [{ label: copy.notInterested, destructive: true, onPress: () => onNotInterested(game) }] : []),
    ],
  } : null, [menuOpen, copy, language, speed, setSpeed, onNotInterested, game, enterFullscreen]);

  return (
    <Pressable testID="trailer-item" style={[styles.item, { height }]} onPress={onPress} accessible={false}>
      {/* Landscape trailers are shown whole; a blurred, darkened copy of the cover fills the rest. */}
      <Image
        testID="backdrop"
        source={{ uri: game.trailer.thumbnail }}
        recyclingKey={game.trailer.thumbnail}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        blurRadius={BACKDROP_BLUR}
        transition={0}
      />
      <View style={styles.backdropShade} />
      <Animated.View testID="zoom-layer" style={[StyleSheet.absoluteFill, zoomStyle]}>
        {mounted && !failed ? (
          <TrailerPlayer
            key={source}
            appid={game.appid}
            source={source}
            thumbnail={game.trailer.thumbnail}
            active={active}
            paused={paused}
            muted={muted}
            rate={holding ? HOLD_SPEED : speed}
            ref={playerRef}
            onProgress={onProgress}
            onFullscreenEntered={onFullscreenEnter}
            onFullscreenLeft={onFullscreenExit}
            tracker={tracker}
            onError={() => setFailedId(game.appid)}
          />
        ) : (
          <Image
            testID="thumbnail"
            source={{ uri: game.trailer.thumbnail }}
            recyclingKey={game.trailer.thumbnail}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            transition={0}
          />
        )}
      </Animated.View>
      {mounted && failed && (
        <View style={styles.unavailable}>
          <Text style={styles.unavailableText}>{copy.trailerUnavailable}</Text>
        </View>
      )}
      {/* Stops above the timeline, which owns the touches in its own band. */}
      <GestureDetector gesture={gestures}>
        <View
          testID="long-press-zone"
          style={[styles.longPressZone, { bottom: insets.bottom + TIMELINE_HEIGHT }]}
          onLayout={(e) => { const w = e.nativeEvent.layout.width; boxW.value = w; setZoneWidth(w); }}
        />
      </GestureDetector>
      <TrailerAccess
        name={game.name}
        onToggle={onTogglePause}
        onSpeed={canHold ? () => setMenuOpen(true) : undefined}
        onFullscreen={canHold ? enterFullscreen : undefined}
      />
      {!zoomed && <GameOverlay
        game={game}
        price={prices.prices[String(game.appid)]}
        currency={prices.currency}
        onInfo={() => onInfo(game.appid)}
        answers={discover && onNotInterested ? { onNotInterested: () => onNotInterested(game) } : undefined}
        heart={heart}
      />}
      {active && mounted && !failed && (
        <View testID="timeline-bar" style={[styles.timeline, { bottom: insets.bottom }]}>
          <ProgressTimeline ref={progressRef} playerRef={playerRef} hidden={zoomed} onScrubbingChange={onScrub} />
        </View>
      )}
      {userPaused && active && (
        <PausedControls muted={muted} onToggleMute={onToggleMute} />
      )}
      {holding && (
        <View testID="hold-indicator" style={[styles.holdBadge, { top: insets.top + TOP_BAR_HEIGHT + 12 }]}>
          <Text style={styles.holdText}>2x ▸▸</Text>
        </View>
      )}
      <ActionMenu menu={menu} onClose={() => setMenuOpen(false)} />
      <HeartBurst trigger={burst} />
    </Pressable>
  );
}

export const TrailerItem = memo(TrailerItemImpl);

const BACKDROP_BLUR = 25;
const HOLD_SPEED = 2;
const EDGE = 0.2;
const LONG_PRESS_MS = 400;
/** The finger may drift this far before the hold fails (a swipe wins). */
const LONG_PRESS_SLOP = 10;

const styles = StyleSheet.create({
  item: { width: '100%', backgroundColor: colors.black, overflow: 'hidden' },
  backdropShade: { ...StyleSheet.absoluteFill, backgroundColor: black(0.35) },
  longPressZone: { position: 'absolute', top: 0, left: 0, right: 0 },
  holdBadge: {
    position: 'absolute', alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12,
    backgroundColor: black(0.6), pointerEvents: 'none',
  },
  holdText: { color: colors.white, fontSize: 14, fontWeight: '700' },
  timeline: { position: 'absolute', left: 0, right: 0 },
  unavailable: {
    position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center',
    backgroundColor: black(0.45),
  },
  unavailableText: { color: colors.white, fontSize: 16, fontWeight: '600' },
});
