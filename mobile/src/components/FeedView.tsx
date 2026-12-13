import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform as RNPlatform, StyleSheet, View } from 'react-native';
import type { CatalogGame } from '@shared/catalog';
import type { CatalogData } from '../data/catalogClient';
import type { FeedEntry } from '../feed/entry';
import { FEED_CONFIG } from '../feed/config';
import type { Platform } from '../feed/eligibility';
import { filterKey, type FeedFilter } from '../feed/filters';
import { useMute } from '../feed/MuteProvider';
import { useProfile } from '../feed/ProfileProvider';
import { usePlaybackPaused } from '../feed/useAppActive';
import { useFeed, type FeedSource, type SearchSeed } from '../feed/useFeed';
import { useSaved } from '../saved/SavedProvider';
import { INTERESTED } from '../saved/saved';
import { useToast } from './Toast';
import { useCopy } from '../settings/SettingsProvider';
import { useViewSession } from '../feed/useViewSession';
import { ViewTracker } from '../feed/viewTracker';
import { EmptyState } from './EmptyState';
import { FeedList, type FeedListHandle } from './FeedList';

interface Props {
  data: CatalogData;
  filter: FeedFilter;
  /** False while another screen covers this one: playback and dwell time pause. */
  focused: boolean;
  emptyMessage: string;
  /** 'discover' ranks the least liked games, adds answer buttons and keeps hidden games in the list. */
  source?: FeedSource;
  /** Source 'search': what opens the list and what the similar games are based on. */
  search?: SearchSeed;
}

/** The vertical trailer feed for one filter: ranking, view tracking, mute, tap-to-pause. */
export function FeedView({ data, filter, focused, emptyMessage, source = 'feed', search }: Props) {
  const discover = source === 'discover';
  const copy = useCopy();
  const toast = useToast();
  const { state: savedState, saveInterested } = useSaved();
  const platform: Platform = RNPlatform.OS === 'web' ? 'web' : 'native';
  const router = useRouter();
  const { profile, loaded, record, markSeen, hide } = useProfile();
  const activeRef = useRef(0);
  const isPristine = useCallback(() => activeRef.current === 0, []);
  // The overload for a source known only at run time returns catalog games, which is what every source but 'search' yields;
  // widening it to entries keeps the search stubs that the list may hold.
  const { items: built, loadMore }: { items: FeedEntry[]; loadMore(): boolean } = useFeed({ data, profile, filter, platform, source, search, loaded, isPristine });
  // Games hidden elsewhere leave the list as it is shown, without rebuilding it or losing the position. Only the
  // games you answer in this session stay behind you; older hidden ones never show.
  const hiddenNow = useRef(new Set<number>());
  // Search: a game that was already hidden when the feed opened still shows if it leads the list (you tapped it).
  const hiddenAtOpen = useRef<Set<number> | null>(null);
  if (loaded && hiddenAtOpen.current === null) {
    const leading = new Set((source === 'search' ? search?.leading ?? [] : []).map((e) => e.appid));
    hiddenAtOpen.current = new Set(profile.hidden.filter((id) => leading.has(id)));
  }
  // Store games that must not show: adult ones, and in a query the failed or unsellable ones.
  const [dropped, setDropped] = useState<ReadonlySet<number>>(new Set());
  const onDrop = useCallback((appid: number) => setDropped((d) => (d.has(appid) ? d : new Set(d).add(appid))), []);
  const items = useMemo(() => {
    if (profile.hidden.length === 0 && dropped.size === 0) return built;
    const hidden = new Set(profile.hidden);
    hiddenNow.current.forEach((id) => hidden.delete(id));
    hiddenAtOpen.current?.forEach((id) => hidden.delete(id));
    return built.filter((g) => !hidden.has(g.appid) && !dropped.has(g.appid));
  }, [built, profile.hidden, dropped]);
  // Genres of store games, known once their details arrive: until then watching them counts for nothing.
  const storeGenres = useRef(new Map<number, string[]>());
  const onResolved = useCallback((appid: number, genres: string[]) => { storeGenres.current.set(appid, genres); }, []);
  const genresOf = useCallback((appid: number) => storeGenres.current.get(appid), []);
  const { muted, toggleMute } = useMute();
  const [tracker] = useState(() => new ViewTracker());
  const paused = usePlaybackPaused(focused);
  // A tap pauses the trailer; it stays paused when the system pause ends, and a new item starts playing.
  const [userPaused, setUserPaused] = useState(false);
  const { active, onActiveChange: changeActive } = useViewSession({ tracker, items, paused: paused || userPaused, record, markSeen, genresOf });
  activeRef.current = active;
  // Same update as the index change, so the pause icon never shows for a render on the new item.
  const onActiveChange = useCallback((index: number) => {
    setUserPaused(false);
    changeActive(index);
  }, [changeActive]);
  const onTogglePause = useCallback(() => setUserPaused((p) => !p), []);

  // Discover: the list ran out while the last game was being answered.
  const [exhausted, setExhausted] = useState(false);
  // New data (a catalog refresh or a region change) may bring games again.
  useEffect(() => { setExhausted(false); }, [data]);
  const hasItems = items.length > 0 && !exhausted;
  useEffect(() => {
    if (hasItems && active >= items.length - FEED_CONFIG.loadMoreThreshold) loadMore();
  }, [active, hasItems, items.length, loadMore]);

  const listRef = useRef<FeedListHandle>(null);
  // Index to advance to once loadMore has delivered it.
  const [advanceTo, setAdvanceTo] = useState<number | null>(null);
  useEffect(() => {
    if (advanceTo === null || advanceTo >= items.length) return;
    setAdvanceTo(null);
    listRef.current?.scrollToIndex(advanceTo);
  }, [advanceTo, items.length]);
  const advance = useCallback((index: number) => {
    if (index < items.length) listRef.current?.scrollToIndex(index);
    else if (loadMore()) setAdvanceTo(index);
    // For you keeps the answered game on screen; only Discover (where nothing is left to show) ends in the empty state.
    else if (discover) setExhausted(true);
  }, [items.length, loadMore, discover]);

  // Each answer counts once per game, however fast the taps come.
  const onNotInterested = useCallback((game: CatalogGame) => {
    if (hiddenNow.current.has(game.appid)) return;
    hiddenNow.current.add(game.appid);
    record('notInterested', game.genres);
    hide(game.appid);
    markSeen(game.appid);
    advance(items.findIndex((g) => g.appid === game.appid) + 1);
  }, [record, hide, markSeen, advance, items]);
  const isInterested = useCallback((appid: number) => {
    const saved = savedState.games[String(appid)];
    return !!saved && !saved.deleted && saved.folders.includes(INTERESTED);
  }, [savedState]);
  const onInterested = useCallback((game: CatalogGame) => {
    if (isInterested(game.appid)) return;
    record('interested', game.genres);
    saveInterested(game);
    markSeen(game.appid);
    toast.show(copy.savedToInterested);
  }, [isInterested, record, saveInterested, markSeen, toast, copy]);

  const onInfo = useCallback((appid: number) => router.push(`/game/${appid}`), [router]);

  return (
    <View style={styles.container}>
      {hasItems ? (
        <FeedList
          items={items}
          prices={data.prices}
          platform={platform}
          active={active}
          muted={muted}
          paused={paused || userPaused}
          userPaused={userPaused}
          tracker={tracker}
          onActiveChange={onActiveChange}
          onToggleMute={toggleMute}
          onTogglePause={onTogglePause}
          onInfo={onInfo}
          onNotInterested={onNotInterested}
          onInterested={discover ? onInterested : undefined}
          isInterested={discover ? isInterested : undefined}
          onResolved={onResolved}
          onDrop={onDrop}
          ref={listRef}
          listKey={source === 'search' ? 'search' : filterKey(filter)}
        />
      ) : (
        <EmptyState message={emptyMessage} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
});
