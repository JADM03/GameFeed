import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import type { CatalogGame, PriceEntry } from '@shared/catalog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCart } from '../cart/CartProvider';
import { useCatalog } from '../data/CatalogDataProvider';
import { pickSource, type Platform } from '../feed/eligibility';
import { useMute } from '../feed/MuteProvider';
import { usePlayback } from '../feed/PlaybackProvider';
import { usePlaybackPaused } from '../feed/useAppActive';
import { ViewTracker } from '../feed/viewTracker';
import type { SavedGame } from '../saved/saved';
import { useSaved } from '../saved/SavedProvider';
import { useCopy } from '../settings/SettingsProvider';
import { ErrorState } from './ErrorState';
import { useSaveAction } from './FolderSheet';
import { CommentButton } from './CommentButton';
import { LikeButton } from './LikeButton';
import { ShareButton } from './ShareButton';
import { useToast } from './Toast';
import { PriceLine } from './GameOverlay';
import { FullScreenButton } from './FullScreenButton';
import { ProgressTimeline, type ProgressTimelineHandle } from './ProgressTimeline';
import { TIMELINE_HEIGHT } from './Timeline';
import { TrailerPlayer, type TrailerPlayerHandle } from './TrailerPlayer';

const platform: Platform = RNPlatform.OS === 'web' ? 'web' : 'native';

interface Props {
  appid: number;
  /** The visible page (always true on the details route). */
  active: boolean;
  /** The screen is focused. */
  focused: boolean;
  /** The timeline is being dragged: a pager around the page must not scroll. */
  onScrubbingChange?(scrubbing: boolean): void;
}

/** One game's details: trailer on top (tap pauses), price, cart, save; a saved game missing from the catalog shows its saved image, name, a note and "View on Steam". */
export function GameDetailsView({ appid, active, focused, onScrubbingChange }: Props) {
  const catalog = useCatalog();
  const copy = useCopy();
  const { state } = useSaved();

  if (catalog.status === 'loading') {
    return <View style={styles.center}><ActivityIndicator color="#fff" size="large" /></View>;
  }
  if (catalog.status === 'error') return <ErrorState onRetry={catalog.retry} />;

  const { catalog: { games }, prices } = catalog.data;
  const game = games.find((g) => g.appid === appid);
  if (game) {
    return <CatalogDetails game={game} price={prices.prices[String(appid)]} currency={prices.currency} active={active} focused={focused} onScrubbingChange={onScrubbingChange} />;
  }
  // A tombstone (just unsaved from this page) keeps the page up, showing "Save".
  const savedGame = state.games[String(appid)];
  if (savedGame) return <MissingDetails game={savedGame} />;
  return <View style={styles.center}><Text style={styles.message}>{copy.notFound}</Text></View>;
}

type CatalogProps = {
  game: CatalogGame;
  price: PriceEntry | undefined;
  currency: string;
  active: boolean;
  focused: boolean;
  onScrubbingChange?(scrubbing: boolean): void;
};

function CatalogDetails({ game, price, currency, active, focused, onScrubbingChange }: CatalogProps) {
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const cart = useCart();
  const { isSaved } = useSaved();
  const toggleSave = useSaveAction();
  const { muted, toggleMute } = useMute();
  const { speed } = usePlayback();
  const paused = usePlaybackPaused(focused);
  const tracker = useMemo(() => new ViewTracker(), []);
  const [userPaused, setUserPaused] = useState(false);
  const [failedId, setFailedId] = useState<number | null>(null);
  const playerRef = useRef<TrailerPlayerHandle>(null);
  const progressRef = useRef<ProgressTimelineHandle>(null);
  const onProgress = useCallback((current: number, duration: number) => progressRef.current?.report(current, duration), []);
  const [scrubbing, setScrubbing] = useState(false);
  const scrubCb = useRef(onScrubbingChange);
  scrubCb.current = onScrubbingChange;
  const onScrub = useCallback((s: boolean) => { setScrubbing(s); scrubCb.current?.(s); }, []);

  const source = pickSource(game.trailer, platform);
  const failed = source === null || failedId === game.appid;
  const playing = active && !paused && !userPaused;

  // The details view measures its own views but records no feed signals.
  useEffect(() => {
    if (!active) return;
    tracker.start(game.appid);
    return () => { tracker.finish(); };
  }, [active, game.appid, tracker]);
  // Leaving the page (or switching game) forgets a manual pause, so coming back plays again.
  useEffect(() => { if (!active) setUserPaused(false); }, [active]);
  useEffect(() => { setUserPaused(false); }, [game.appid]);

  const inCart = cart.has(game.appid);
  const saved = isSaved(game.appid);
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }} scrollEnabled={!scrubbing}>
      <Pressable testID="details-trailer" style={[styles.media, { marginTop: insets.top }]} onPress={() => setUserPaused((p) => !p)} accessibilityRole="button" accessibilityLabel={copy.gameDetails}>
        {!failed ? (
          <TrailerPlayer
            key={source}
            appid={game.appid}
            source={source}
            thumbnail={game.trailer.thumbnail}
            active={active}
            paused={!playing}
            muted={muted}
            rate={speed}
            ref={playerRef}
            onProgress={onProgress}
            tracker={tracker}
            onError={() => setFailedId(game.appid)}
          />
        ) : (
          <Image testID="details-image" source={{ uri: game.headerImage }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
        )}
        {!failed && (
          <View style={styles.timeline}>
            <ProgressTimeline ref={progressRef} playerRef={playerRef} onScrubbingChange={onScrub} />
          </View>
        )}
        {!failed && <FullScreenButton style={styles.fullScreenButton} size={20} onPress={() => { void playerRef.current?.enterFullscreen(); }} />}
        {!failed && (
          <Pressable style={styles.muteButton} onPress={toggleMute} accessibilityRole="button" accessibilityLabel={muted ? copy.soundOff : copy.soundOn} hitSlop={8}>
            <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={22} color="#fff" />
          </Pressable>
        )}
        {userPaused && active && !failed && (
          <View testID="play-icon" style={styles.playIcon}>
            <Ionicons name="play" size={56} color="rgba(255,255,255,0.8)" />
          </View>
        )}
      </Pressable>
      <View style={styles.body}>
        <Text style={styles.name}>{game.name}</Text>
        <PriceLine game={game} price={price} currency={currency} size="lg" />
        <Pressable
          style={[styles.cartButton, inCart && styles.cartButtonOn]}
          onPress={() => cart.add(game, price, currency)}
          disabled={inCart}
          accessibilityRole="button"
          accessibilityLabel={inCart ? copy.inCart : copy.addToCart}
          accessibilityState={{ disabled: inCart }}
        >
          <Ionicons name={inCart ? 'checkmark' : 'cart-outline'} size={22} color={inCart ? '#fff' : '#000'} />
          <Text style={[styles.cartText, inCart && styles.cartTextOn]}>{inCart ? copy.inCart : copy.addToCart}</Text>
        </Pressable>
        <View style={styles.saveRow}>
          <Pressable
            style={[styles.saveButton, styles.saveGrow, saved && styles.saveButtonOn]}
            onPress={() => toggleSave(game)}
            accessibilityRole="button"
            accessibilityLabel={saved ? copy.saved : copy.save}
            accessibilityState={{ selected: saved }}
          >
            <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={22} color={saved ? '#a4d007' : '#fff'} />
            <Text style={styles.saveText}>{saved ? copy.saved : copy.save}</Text>
          </Pressable>
          <LikeButton game={game} variant="row" />
          <CommentButton game={game} variant="row" />
          <ShareButton game={game} variant="row" />
        </View>
        {game.releaseDateRaw !== '' && <Text style={styles.meta}>{game.releaseDateRaw}</Text>}
        {!game.comingSoon && <Text style={styles.meta}>{copy.reviews(game.reviewCount)}</Text>}
        <Tags items={game.genres} />
        <Tags items={game.categories} muted />
      </View>
    </ScrollView>
  );
}

/**
 * A game that left the catalog is toggled through its SavedGame record (the catalog entry is gone):
 * unsave keeps the record, Undo restores it as it was, and saving again starts a fresh record in no folder.
 */
function MissingDetails({ game: record }: { game: SavedGame }) {
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const { unsave, restore } = useSaved();
  const toast = useToast();
  const { appid, name, headerImage } = record;
  const saved = !record.deleted;
  const toggle = () => {
    if (saved) {
      unsave(appid);
      toast.show(copy.removedFromSaved, { label: copy.undo, onPress: () => restore(record) });
    } else {
      restore({ ...record, folders: [], savedAt: Date.now() });
      toast.show(copy.savedToast);
    }
  };
  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
      {headerImage !== '' && (
        <Image testID="details-image" source={{ uri: headerImage }} style={[styles.media, { marginTop: insets.top }]} contentFit="cover" transition={150} />
      )}
      <View style={[styles.body, headerImage === '' && { paddingTop: insets.top + 64 }]}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.meta}>{copy.notInCatalog}</Text>
        <Pressable
          style={styles.cartButton}
          onPress={() => { void Linking.openURL(`https://store.steampowered.com/app/${appid}`); }}
          accessibilityRole="button"
          accessibilityLabel={copy.viewOnSteam}
        >
          <Ionicons name="open-outline" size={22} color="#000" />
          <Text style={styles.cartText}>{copy.viewOnSteam}</Text>
        </Pressable>
        <View style={styles.saveRow}>
          <Pressable
            style={[styles.saveButton, styles.saveGrow, saved && styles.saveButtonOn]}
            onPress={toggle}
            accessibilityRole="button"
            accessibilityLabel={saved ? copy.saved : copy.save}
            accessibilityState={{ selected: saved }}
          >
            <Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={22} color={saved ? '#a4d007' : '#fff'} />
            <Text style={styles.saveText}>{saved ? copy.saved : copy.save}</Text>
          </Pressable>
          <CommentButton game={{ appid, name, offCatalog: true }} variant="row" />
          <ShareButton game={{ appid, name }} variant="row" />
        </View>
      </View>
    </ScrollView>
  );
}

function Tags({ items, muted = false }: { items: string[]; muted?: boolean }) {
  if (items.length === 0) return null;
  return (
    <View style={styles.tags}>
      {items.map((t) => <Text key={t} style={[styles.tag, muted && styles.tagMuted]}>{t}</Text>)}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000', padding: 24 },
  message: { color: '#fff', fontSize: 16, textAlign: 'center' },
  media: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#111', overflow: 'hidden' },
  playIcon: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
  timeline: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  fullScreenButton: { position: 'absolute', right: 56, bottom: TIMELINE_HEIGHT + 8, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  muteButton: { position: 'absolute', right: 10, bottom: TIMELINE_HEIGHT + 8, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  body: { padding: 16, gap: 10 },
  name: { color: '#fff', fontSize: 24, fontWeight: '700' },
  cartButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, backgroundColor: '#a4d007', marginTop: 6 },
  cartButtonOn: { backgroundColor: 'rgba(255,255,255,0.18)' },
  cartText: { color: '#000', fontSize: 17, fontWeight: '700' },
  cartTextOn: { color: '#fff' },
  saveButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)' },
  saveRow: { flexDirection: 'row', gap: 10 },
  saveGrow: { flex: 1 },
  saveButtonOn: { borderWidth: 1, borderColor: '#a4d007' },
  saveText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  meta: { color: 'rgba(255,255,255,0.75)', fontSize: 14 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  tag: { color: '#fff', fontSize: 13, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' },
  tagMuted: { color: 'rgba(255,255,255,0.8)', backgroundColor: 'rgba(255,255,255,0.08)' },
});
