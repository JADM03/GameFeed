import type { CatalogGame, RegionPrices } from '@shared/catalog';
import { FlashList, type FlashListRef, type ListRenderItemInfo } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import type { Platform } from '../feed/eligibility';
import { isStub, type FeedEntry } from '../feed/entry';
import { activeIndexFor, alignedPageFor, isMounted } from '../feed/pager';
import type { ViewTracker } from '../feed/viewTracker';
import { colors } from '../theme';
import { StoreGameItem } from './StoreGameItem';
import { TrailerItem } from './TrailerItem';

interface Props {
  items: FeedEntry[];
  prices: RegionPrices;
  platform: Platform;
  active: number;
  muted: boolean;
  paused: boolean;
  /** The user paused this trailer with a tap: shows the play icon. `paused` already includes it. */
  userPaused: boolean;
  tracker: ViewTracker;
  onActiveChange(index: number): void;
  onToggleMute(): void;
  onTogglePause(): void;
  onInfo(appid: number): void;
  /** Discover: the side answer buttons. */
  onNotInterested?(game: CatalogGame): void;
  /** The list is Discover: the heart also marks «Interested». */
  discover?: boolean;
  /** A store game's details arrived (see StoreGameItem). */
  onResolved?(appid: number, genres: string[]): void;
  /** A store game must leave the list (see StoreGameItem). */
  onDrop?(appid: number): void;
  /** A new key scrolls the list back to the top (used when the filter replaces the items). */
  listKey: string;
}

export interface FeedListHandle {
  /** Animated scroll to an item; it becomes the active one right away. */
  scrollToIndex(index: number): void;
}

const WEB_SETTLE_MS = 150;
/** Scroll ends this soon after the items were replaced belong to a swipe on the old list. */
const STALE_SCROLL_MS = 300;
/** Covers fetched ahead of the active item (itself included), so they show instantly. */
const PREFETCH_AHEAD = 6;

/** Full-screen vertical pager. Only the active item and its neighbours hold a video player. */
export const FeedList = forwardRef<FeedListHandle, Props>(function FeedList({
  items, prices, platform, active, muted, paused, userPaused, tracker, onActiveChange, onToggleMute, onTogglePause,
  onInfo, onNotInterested, discover, onResolved, onDrop, listKey,
}, ref) {
  const [height, setHeight] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  // Rotating to landscape (full screen) resizes this view, but the feed stays as it was: the page height does not
  // change and no scroll event measured while rotated may pick another trailer.
  const landscape = useRef(false);
  const knownHeight = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;

  // Last index handed to onActiveChange, so a drag end and a momentum end for the same page
  // (before the new `active` prop arrives) activate it only once.
  const settled = useRef(active);
  useEffect(() => { settled.current = active; }, [active]);
  // When the list was last replaced: a swipe still moving on the old list can end just after,
  // and its offset must not pick a page of the new one.
  const replacedAt = useRef(-Infinity);
  // Target of a programmatic scroll still in flight: until it is reached (or the user grabs the
  // list) scroll-driven settles cannot activate any other page.
  const pendingTarget = useRef<number | null>(null);
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (pendingTimer.current) clearTimeout(pendingTimer.current); }, []);
  const dragging = useRef(false);
  // The single place that decides the active index: every path (scroll, drag end, momentum end,
  // web idle, programmatic advance) goes through it.
  const activate = useCallback((index: number | null) => {
    if (landscape.current) return;
    if (Date.now() - replacedAt.current < STALE_SCROLL_MS) return;
    if (pendingTarget.current !== null && index !== null) {
      if (index !== pendingTarget.current) return;
      pendingTarget.current = null;
    }
    if (index === null || index === settled.current) return;
    settled.current = index;
    onActiveChange(index);
  }, [onActiveChange]);

  const settle = useCallback(
    (offsetY: number) => activate(activeIndexFor(offsetY, height, items.length)),
    [activate, height, items.length],
  );

  const onMomentumScrollEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => settle(e.nativeEvent.contentOffset.y),
    [settle],
  );

  // A drag released exactly on a page gets no momentum events on Android: settle it right away.
  const onScrollEndDrag = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      dragging.current = false;
      activate(alignedPageFor(e.nativeEvent.contentOffset.y, height, items.length));
    },
    [activate, height, items.length],
  );

  // The list stays mounted when the filter replaces the items (remounting it destroyed every
  // cell and player at once and left the screen black); it only jumps back to the top.
  const listRef = useRef<FlashListRef<FeedEntry>>(null);
  const shownKey = useRef(listKey);
  useLayoutEffect(() => {
    if (shownKey.current === listKey) return;
    shownKey.current = listKey;
    replacedAt.current = Date.now();
    pendingTarget.current = null;
    dragging.current = false;
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
  }, [listKey]);

  // Programmatic advance (Discover answers): the target is activated without waiting for a scroll
  // end event, which animated scrolls do not report on every platform.
  const activateRef = useRef(activate);
  activateRef.current = activate;
  useImperativeHandle(ref, () => ({
    scrollToIndex(index: number) {
      listRef.current?.scrollToIndex({ index, animated: true });
      pendingTarget.current = null;
      activateRef.current(index);
      pendingTarget.current = index;
      // A scroll that produces no events (same page, clamped) must not leave the guard set.
      if (pendingTimer.current) clearTimeout(pendingTimer.current);
      pendingTimer.current = setTimeout(() => { pendingTarget.current = null; }, STALE_SCROLL_MS + 500);
    },
  }), []);

  // Each URL is prefetched once; covers of a new list or batch are then ready before their cells.
  const prefetched = useRef(new Set<string>());
  useEffect(() => {
    const urls = items.slice(active, active + PREFETCH_AHEAD)
      .map((g) => (isStub(g) ? g.headerImage : g.trailer.thumbnail))
      .filter((url) => url !== '')
      .filter((url) => !prefetched.current.has(url));
    if (urls.length === 0) return;
    urls.forEach((url) => prefetched.current.add(url));
    Image.prefetch(urls).catch(() => {});
  }, [items, active]);

  // Web has no momentum events and Android can skip them (slow snaps, chained flings): settle on
  // the page the list rests on once scrolling has been idle for a moment. Never mid-drag.
  const webTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height: h } = e.nativeEvent.layout;
    const wasLandscape = landscape.current;
    // Only a rotation of a feed that already has its portrait height counts: web windows and tablets that are
    // wide from the start must still lay the feed out.
    landscape.current = platform !== 'web' && knownHeight.current && width > h;
    if (landscape.current !== wasLandscape) {
      // Offsets measured around a rotation belong to the other geometry: drop any pending settle.
      if (webTimer.current) clearTimeout(webTimer.current);
      pendingTarget.current = null;
      dragging.current = false;
    }
    if (landscape.current) return;
    knownHeight.current = true;
    setHeight(h);
    // Back in portrait the content was laid out again: put the active trailer back on screen.
    if (wasLandscape) listRef.current?.scrollToOffset({ offset: activeRef.current * h, animated: false });
  }, [platform]);
  // Also dropped when the list is replaced, so a stale offset never settles on the new list.
  useEffect(() => () => { if (webTimer.current) clearTimeout(webTimer.current); }, [listKey]);
  const onIdleSettleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (landscape.current) return;
    const y = e.nativeEvent.contentOffset.y;
    if (webTimer.current) clearTimeout(webTimer.current);
    webTimer.current = setTimeout(() => {
      if (dragging.current) return;
      // Scrolling stopped: the programmatic animation (if any) is over, whatever page it rests on.
      pendingTarget.current = null;
      settle(y);
    }, WEB_SETTLE_MS);
  }, [settle]);
  // A disabled list (scrubbing/zoom) reports no drag end.
  useEffect(() => { if (scrubbing || zoomed) dragging.current = false; }, [scrubbing, zoomed]);
  const onScrollBeginDrag = useCallback(() => {
    dragging.current = true;
    pendingTarget.current = null;
  }, []);

  const renderPage = useCallback(({ item, index }: ListRenderItemInfo<FeedEntry>) => isStub(item) ? (
    <StoreGameItem
      stub={item}
      prices={prices}
      height={height}
      near={isMounted(index, active)}
      active={index === active}
      muted={muted}
      paused={paused}
      userPaused={userPaused}
      onToggleMute={onToggleMute}
      onTogglePause={onTogglePause}
      onInfo={onInfo}
      onNotInterested={onNotInterested}
      discover={discover}
      onScrubbingChange={setScrubbing}
      onZoomChange={setZoomed}
      onResolved={onResolved}
      onDrop={onDrop}
      tracker={tracker}
      platform={platform}
    />
  ) : (
    <TrailerItem
      game={item}
      prices={prices}
      height={height}
      mounted={isMounted(index, active)}
      active={index === active}
      muted={muted}
      paused={paused}
      userPaused={userPaused}
      onToggleMute={onToggleMute}
      onTogglePause={onTogglePause}
      onInfo={onInfo}
      onNotInterested={onNotInterested}
      discover={discover}
      onScrubbingChange={setScrubbing}
      onZoomChange={setZoomed}
      tracker={tracker}
      platform={platform}
    />
  ), [
    prices, height, active, muted, paused, userPaused, onToggleMute, onTogglePause, onInfo, onNotInterested, discover,
    onResolved, onDrop, tracker, platform,
  ]);

  // A screen reader only reads the page on screen, not the neighbours that are ready above and below.
  const renderItem = useCallback((info: ListRenderItemInfo<FeedEntry>) => (
    <View
      accessibilityElementsHidden={info.index !== active}
      importantForAccessibility={info.index === active ? 'auto' : 'no-hide-descendants'}
    >
      {renderPage(info)}
    </View>
  ), [renderPage, active]);

  return (
    <View style={styles.container} onLayout={onLayout} testID="feed-list">
      {height > 0 && (
        <FlashList
          ref={listRef}
          testID="feed-pager"
          data={items}
          renderItem={renderItem}
          keyExtractor={keyFor}
          getItemType={typeOf}
          extraData={renderItem} // changes whenever active/muted/paused/height change
          pagingEnabled
          scrollEnabled={!scrubbing && !zoomed}
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          drawDistance={height}
          onMomentumScrollEnd={onMomentumScrollEnd}
          onScrollEndDrag={platform === 'web' ? undefined : onScrollEndDrag}
          onScrollBeginDrag={platform === 'web' ? undefined : onScrollBeginDrag}
          onScroll={onIdleSettleScroll}
          scrollEventThrottle={platform === 'web' ? 32 : 16}
        />
      )}
    </View>
  );
});

// A long session can recycle games into later batches, so the position is part of the key.
const keyFor = (item: FeedEntry, index: number) => `${item.appid}:${index}`;
// Store pages and trailers are different cells: the list never recycles one into the other.
const typeOf = (item: FeedEntry) => (isStub(item) ? 'store' : 'trailer');

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.black },
});
