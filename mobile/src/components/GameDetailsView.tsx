import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import type { CatalogGame, PriceEntry } from '@shared/catalog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCatalog } from '../data/CatalogDataProvider';
import { pickSource } from '../feed/eligibility';
import { isGem } from '../feed/filters';
import { useMute } from '../feed/MuteProvider';
import { currentPlatform } from '../feed/platform';
import { SPEEDS, usePlayback } from '../feed/PlaybackProvider';
import { usePlaybackPaused } from '../feed/useAppActive';
import { ViewTracker } from '../feed/viewTracker';
import { formatSpeed } from '../format';
import type { SavedGame } from '../saved/saved';
import { useSaved } from '../saved/SavedProvider';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { toCatalogGame } from '../steam/liveGame';
import { isLiveEligible } from '../steam/storeApi';
import { useLiveGame } from '../steam/useLiveGame';
import { useStoreDetails } from '../steam/useStoreDetails';
import { colors, white } from '../theme';
import { ActionMenu, type MenuSpec } from './ActionMenu';
import { CartButton } from './CartButton';
import { CommentButton } from './CommentButton';
import { ErrorState } from './ErrorState';
import { GemTag, PriceLine } from './GameOverlay';
import { LikeButton } from './LikeButton';
import { PausedControls } from './PausedControls';
import { ProgressTimeline, type ProgressTimelineHandle } from './ProgressTimeline';
import { BookmarkButton, SaveButton } from './SaveButton';
import { ShareButton } from './ShareButton';
import { SteamButton } from './SteamButton';
import { useToast } from './Toast';
import { TrailerAccess } from './TrailerAccess';
import { TrailerPlayer, type TrailerPlayerHandle } from './TrailerPlayer';
import { WishlistButton } from './WishlistButton';

const platform = currentPlatform();

interface Props {
  appid: number;
  /** The visible page (always true on the details route). */
  active: boolean;
  /** The screen is focused. */
  focused: boolean;
  /** The timeline is being dragged: a pager around the page must not scroll. */
  onScrubbingChange?(scrubbing: boolean): void;
}

/**
 * One game's details: trailer on top (tap pauses), price and a row of icon buttons. A game that is not in the catalog is
 * asked to Steam.
 */
export function GameDetailsView({ appid, active, focused, onScrubbingChange }: Props) {
  const catalog = useCatalog();
  const copy = useCopy();
  const { state } = useSaved();

  if (catalog.status === 'loading') {
    return <View style={styles.center}><ActivityIndicator color={colors.white} size="large" /></View>;
  }
  if (catalog.status === 'error') return <ErrorState onRetry={catalog.retry} />;

  const { catalog: { games }, prices } = catalog.data;
  const game = games.find((g) => g.appid === appid);
  if (game) {
    return (
      <CatalogDetails
        game={game}
        price={prices.prices[String(appid)]}
        currency={prices.currency}
        active={active}
        focused={focused}
        onScrubbingChange={onScrubbingChange}
      />
    );
  }
  // A tombstone (just unsaved from this page) keeps the page up, showing "Save".
  const savedGame = state.games[String(appid)];
  if (!Number.isInteger(appid) || appid <= 0) return <View style={styles.center}><Text style={styles.message}>{copy.notFound}</Text></View>;
  return (
    <LiveDetails
      key={appid}
      appid={appid}
      saved={savedGame}
      active={active}
      focused={focused}
      onScrubbingChange={onScrubbingChange}
    />
  );
}

/**
 * A game outside the catalog (shared in a chat, or saved from the search): the same page, with what Steam says. A saved
 * one shows what was stored while Steam answers or when it fails.
 */
function LiveDetails({ appid, saved, ...page }: Props & { saved: SavedGame | undefined }) {
  const copy = useCopy();
  const { outcome, retry } = useLiveGame(appid);
  const game = useMemo(() => (outcome?.kind === 'ok' ? toCatalogGame(outcome.game) : null), [outcome]);
  if (outcome?.kind === 'ok' && game) {
    return (
      <CatalogDetails
        {...page}
        game={game}
        price={outcome.price ?? undefined}
        currency={outcome.currency ?? ''}
        sellable={isLiveEligible(outcome.game, outcome.price)}
      />
    );
  }
  if (saved) return <MissingDetails game={saved} />;
  if (outcome === null) return <View style={styles.center}><ActivityIndicator color={colors.white} size="large" /></View>;
  return (
    <View style={styles.center}>
      <Text style={styles.message}>{copy.notAvailable}</Text>
      {outcome.kind === 'failed' && (
        <View style={styles.failedActions}>
          <Pressable style={styles.retry} onPress={retry} accessibilityRole="button">
            <Text style={styles.retryText}>{copy.retry}</Text>
          </Pressable>
          <SteamButton appid={appid} variant="wide" />
        </View>
      )}
    </View>
  );
}

type CatalogProps = {
  game: CatalogGame;
  price: PriceEntry | undefined;
  currency: string;
  /** False for a game that is not sold in the region: it cannot go to the cart. */
  sellable?: boolean;
  active: boolean;
  focused: boolean;
  onScrubbingChange?(scrubbing: boolean): void;
};

function CatalogDetails({
  game, price: catalogPrice, currency: catalogCurrency, sellable = true, active, focused, onScrubbingChange,
}: CatalogProps) {
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const { muted, toggleMute } = useMute();
  const { speed, setSpeed } = usePlayback();
  const { language } = useSettings().settings;
  const store = useStoreDetails(game.appid);
  // Steam's price stands in only when the catalog has none (and then brings its own currency).
  const steamPrice = catalogPrice === undefined ? store.details?.price ?? undefined : undefined;
  const price = catalogPrice ?? steamPrice;
  const currency = steamPrice !== undefined ? store.details?.currency ?? catalogCurrency : catalogCurrency;
  const [menuOpen, setMenuOpen] = useState(false);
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

  const menu = useMemo<MenuSpec | null>(() => menuOpen ? {
    title: copy.speed,
    actions: [
      ...SPEEDS.map((s) => ({
        label: s === 1 ? copy.normalSpeed : formatSpeed(s, language), checked: s === speed, onPress: () => setSpeed(s),
      })),
      { label: copy.fullScreen, onPress: () => { void playerRef.current?.enterFullscreen(); }, afterDismiss: true },
    ],
  } : null, [menuOpen, copy, language, speed, setSpeed]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }} scrollEnabled={!scrubbing}>
      <Pressable
        testID="details-trailer"
        style={[styles.media, { marginTop: insets.top }]}
        onPress={() => setUserPaused((p) => !p)}
        onLongPress={failed ? undefined : () => setMenuOpen(true)}
        accessible={false}
      >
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
          <Image
            testID="details-image"
            source={{ uri: game.headerImage }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={150}
          />
        )}
        {!failed && (
          <TrailerAccess
            name={game.name}
            onToggle={() => setUserPaused((p) => !p)}
            onSpeed={() => setMenuOpen(true)}
            onFullscreen={() => { void playerRef.current?.enterFullscreen(); }}
          />
        )}
        {!failed && (
          <View style={styles.timeline}>
            <ProgressTimeline ref={progressRef} playerRef={playerRef} onScrubbingChange={onScrub} />
          </View>
        )}
        {userPaused && active && !failed && (
          <PausedControls muted={muted} onToggleMute={toggleMute} size={56} />
        )}
      </Pressable>
      <View style={styles.body}>
        <Text style={styles.name}>{game.name}</Text>
        <PriceLine game={game} price={price} currency={currency} size="lg" pending={store.status === 'loading'} />
        <Marks game={game} />
        <View testID="details-actions" style={styles.actionRow}>
          {sellable && !game.comingSoon && <CartButton game={game} price={price} currency={currency} variant="tile" />}
          <SaveButton game={game} variant="tile" />
          <LikeButton game={game} variant="tile" />
          <CommentButton game={game} variant="tile" />
          <ShareButton game={game} variant="tile" />
          <SteamButton appid={game.appid} />
        </View>
        {game.comingSoon && <WishlistButton game={game} variant="wide" />}
        {game.releaseDateRaw !== '' && <Text style={styles.meta}>{game.releaseDateRaw}</Text>}
        {!game.comingSoon && <Text style={styles.meta}>{copy.reviews(game.reviewCount, game.positive)}</Text>}
        <Tags items={game.genres.map(copy.genre)} />
        <Tags items={game.categories} muted />
        <StoreSections store={store} />
      </View>
      <ActionMenu menu={menu} onClose={() => setMenuOpen(false)} />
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
        <Image
          testID="details-image"
          source={{ uri: headerImage }}
          style={[styles.media, { marginTop: insets.top }]}
          contentFit="cover"
          transition={150}
        />
      )}
      <View style={[styles.body, headerImage === '' && { paddingTop: insets.top + 64 }]}>
        <Text style={styles.name}>{name}</Text>
        <Text style={styles.meta}>{copy.notInCatalog}</Text>
        <View testID="details-actions" style={styles.actionRow}>
          <BookmarkButton saved={saved} onPress={toggle} variant="tile" />
          <CommentButton game={{ appid, name, offCatalog: true }} variant="tile" />
          <ShareButton game={{ appid, name }} variant="tile" />
          <SteamButton appid={appid} />
        </View>
      </View>
    </ScrollView>
  );
}

const SKELETON_SHOTS = [0, 1];

/** Steam's own text and pictures: grey placeholders while they load, nothing at all if Steam gives none. */
function StoreSections({ store }: { store: ReturnType<typeof useStoreDetails> }) {
  const copy = useCopy();
  if (store.status === 'failed') return null;
  if (store.status === 'loading' || store.details === null) {
    return (
      <View style={styles.sections}>
        <View testID="details-skeleton" style={[styles.skeleton, { height: 14 }]} />
        <View testID="details-skeleton" style={[styles.skeleton, { height: 14, width: '70%' }]} />
        <View style={styles.shots}>
          {SKELETON_SHOTS.map((i) => <View key={i} testID="details-skeleton" style={[styles.shot, styles.skeleton]} />)}
        </View>
      </View>
    );
  }
  const { description, screenshots, developers, publishers } = store.details;
  const studio = [
    developers.length > 0 ? copy.developer(developers.join(', ')) : null,
    publishers.length > 0 ? copy.publisher(publishers.join(', ')) : null,
  ].filter((part): part is string => part !== null).join(' · ');
  return (
    <View style={styles.sections}>
      {description !== '' && <Text style={styles.description}>{description}</Text>}
      {screenshots.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shots}>
          {screenshots.map((s) => (
            <Image
              key={s.full}
              testID="details-shot"
              source={{ uri: s.thumb }}
              style={styles.shot}
              contentFit="cover"
              transition={150}
            />
          ))}
        </ScrollView>
      )}
      {studio !== '' && <Text style={styles.meta}>{studio}</Text>}
    </View>
  );
}

const DECK_COLORS = { 1: white(0.5), 2: colors.warning, 3: colors.success } as const;

/** «Hidden gem» and Steam's Deck rating, for the games that have them. */
function Marks({ game }: { game: CatalogGame }) {
  const copy = useCopy();
  const gem = isGem(game);
  if (!gem && game.deck === undefined) return null;
  return (
    <View style={styles.marks}>
      {gem && <GemTag />}
      {game.deck !== undefined && (
        <View style={styles.deck}>
          <Ionicons name="game-controller-outline" size={18} color={DECK_COLORS[game.deck]} />
          <Text style={[styles.deckText, { color: DECK_COLORS[game.deck] }]}>{copy.deck[game.deck]}</Text>
        </View>
      )}
    </View>
  );
}

function Tags({ items, muted = false }: { items: string[]; muted?: boolean }) {
  // Steam repeats some labels, and sends the ones it has not translated as a code like «#category_…».
  const labels = [...new Set(items)].filter((t) => !t.startsWith('#'));
  if (labels.length === 0) return null;
  return (
    <View style={styles.tags}>
      {labels.map((t) => <Text key={t} style={[styles.tag, muted && styles.tagMuted]}>{t}</Text>)}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.black, padding: 24 },
  message: { color: colors.white, fontSize: 16, textAlign: 'center' },
  failedActions: { alignSelf: 'stretch', gap: 12, marginTop: 20 },
  retry: { alignItems: 'center', paddingVertical: 14, borderRadius: 12, backgroundColor: white(0.18) },
  retryText: { color: colors.white, fontSize: 17, fontWeight: '700' },
  media: { width: '100%', aspectRatio: 16 / 9, backgroundColor: colors.placeholder, overflow: 'hidden' },
  timeline: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  body: { padding: 16, gap: 10 },
  name: { color: colors.white, fontSize: 24, fontWeight: '700' },
  marks: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  deck: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  deckText: { fontSize: 14, fontWeight: '600' },
  actionRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  meta: { color: white(0.75), fontSize: 14 },
  sections: { gap: 12, marginTop: 8 },
  description: { color: white(0.9), fontSize: 15, lineHeight: 22 },
  shots: { flexDirection: 'row', gap: 8 },
  shot: { width: 240, aspectRatio: 16 / 9, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.placeholder },
  skeleton: { borderRadius: 6, backgroundColor: white(0.1) },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  tag: {
    color: colors.white, fontSize: 13, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999,
    backgroundColor: white(0.18), overflow: 'hidden',
  },
  tagMuted: { color: white(0.8), backgroundColor: white(0.08) },
});
