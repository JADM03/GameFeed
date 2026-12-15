import { Ionicons } from '@expo/vector-icons';
import type { CatalogGame, PriceEntry, RegionPrices } from '@shared/catalog';
import { Image } from 'expo-image';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCart } from '../cart/CartProvider';
import type { StoreStub } from '../feed/entry';
import type { Platform } from '../feed/eligibility';
import type { ViewTracker } from '../feed/viewTracker';
import { storeLang } from '../search/useStoreSearch';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { fetchLiveGame, isLiveEligible, type LiveOutcome } from '../steam/storeApi';
import { PriceLine } from './GameOverlay';
import { CommentButton } from './CommentButton';
import { LikeButton } from './LikeButton';
import { SaveButton } from './SaveButton';
import { ShareButton } from './ShareButton';
import { TrailerItem, type TrailerItemProps } from './TrailerItem';

export interface StoreGameItemProps extends Omit<TrailerItemProps, 'game' | 'mounted' | 'onAddToCart'> {
  stub: StoreStub;
  /** The item is within the preload window: its details are fetched even before it is active. */
  near: boolean;
  /** Told once the store answered, with the game's genres, so the view can count for For you. */
  onResolved?(appid: number, genres: string[]): void;
  /**
   * The page must not stay in the feed: an adult game (never shown), or, unless it is the tapped game, one that
   * failed or is not sold in the region. The view removes it, like a hidden game.
   */
  onDrop?(appid: number): void;
}

type Loaded = { appid: number; result: LiveOutcome };
type LiveOk = Extract<LiveOutcome, { kind: 'ok' }>;

/** A live store game becomes a catalog-shaped game; it only exists in this session. Without a trailer it keeps its cover. */
function toCatalogGame(live: LiveOk['game']): CatalogGame {
  return { ...live, groups: [], quality: 'ok', likes: 0, comments: 0, offCatalog: true, trailer: live.trailer ?? { thumbnail: live.headerImage } };
}

const openSteam = (appid: number) => { void Linking.openURL(`https://store.steampowered.com/app/${appid}`); };

function StoreGameItemImpl({ stub, near, onResolved, onDrop, onInfo: _onInfo, onNotInterested, prices, height, active, tracker, platform, ...rest }: StoreGameItemProps) {
  const copy = useCopy();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();
  const cart = useCart();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const wanted = active || near;
  const done = loaded?.appid === stub.appid;

  useEffect(() => {
    if (!wanted || done) return;
    let cancelled = false;
    fetchLiveGame(stub.appid, settings.region, storeLang(settings.language))
      .catch((): LiveOutcome => ({ kind: 'failed' }))
      .then((result) => {
        if (cancelled) return;
        setLoaded({ appid: stub.appid, result });
        if (result.kind === 'ok') onResolved?.(stub.appid, result.game.genres);
      });
    return () => { cancelled = true; };
    // onResolved only reports; a new function must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, done, stub.appid, settings.region, settings.language]);

  const outcome = done ? loaded.result : null;
  const result = outcome?.kind === 'ok' ? outcome : null;
  const eligible = result !== null && isLiveEligible(result.game, result.price);
  const playable = eligible && result.game.trailer !== null;

  // Adult games never show. Failed or unsellable ones show their «not available» page only when they were tapped.
  const dropped = outcome !== null && (outcome.kind === 'adult' || (!stub.tapped && !eligible));
  useEffect(() => {
    if (dropped) onDrop?.(stub.appid);
    // onDrop only reports.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropped, stub.appid]);

  // A page without a trailer is not a view of a trailer: it never counts as a like or a skip.
  const unplayable = done && !playable;
  useEffect(() => {
    if (active && unplayable && tracker.currentAppid === stub.appid) tracker.errored();
  }, [active, unplayable, tracker, stub.appid]);

  const game = useMemo(() => (result ? toCatalogGame(result.game) : null), [result]);
  const merged = useMemo<RegionPrices>(() => {
    if (!result?.price) return prices;
    return { ...prices, currency: result.currency ?? prices.currency, prices: { ...prices.prices, [stub.appid]: result.price } };
  }, [prices, result, stub.appid]);
  const addToCart = useCallback((g: CatalogGame) => {
    cart.add(g, result?.price ?? undefined, result?.currency ?? prices.currency);
  }, [cart, result, prices.currency]);

  if (playable && game) {
    return <TrailerItem {...rest} game={game} onInfo={openSteam} onNotInterested={onNotInterested} prices={merged} height={height} mounted={near || active} active={active} onAddToCart={addToCart} tracker={tracker} platform={platform as Platform} />;
  }

  const price: PriceEntry | undefined = result?.price ?? undefined;
  if (dropped) return <View testID="store-dropped" style={[styles.item, { height }]} />;

  const status = !done ? null : result === null ? copy.notAvailable : !eligible ? copy.notAvailableRegion : null;
  const inCart = game ? cart.has(game.appid) : false;
  // The details' cover replaces the search result's tiny one once they are loaded.
  const cover = result?.game.headerImage || stub.headerImage;
  return (
    <View testID="store-page" style={[styles.item, { height }]}>
      <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={25} transition={0} />
      <View style={styles.shade} />
      <Image source={{ uri: cover }} style={styles.cover} contentFit="contain" transition={0} />
      <View style={[styles.info, { paddingBottom: insets.bottom + 32 }]}>
        <Text style={styles.name} numberOfLines={2}>{stub.name}</Text>
        {game && eligible && <PriceLine game={game} price={price} currency={result?.currency ?? merged.currency} />}
        {status !== null && <Text style={styles.status}>{status}</Text>}
        <Pressable
          style={styles.steam}
          onPress={() => openSteam(stub.appid)}
          accessibilityRole="button"
          accessibilityLabel={copy.viewOnSteam}
        >
          <Ionicons name="open-outline" size={20} color="#000" />
          <Text style={styles.steamText}>{copy.viewOnSteam}</Text>
        </Pressable>
      </View>
      {game && (
        <View style={[styles.actions, { bottom: insets.bottom + 32 }]}>
          {onNotInterested && (
            <Pressable style={styles.action} onPress={() => onNotInterested(game)} accessibilityRole="button" accessibilityLabel={copy.notInterested} hitSlop={8}>
              <Ionicons name="close-circle-outline" size={30} color="#fff" />
            </Pressable>
          )}
          {eligible && <LikeButton game={game} />}
          {eligible && <CommentButton game={{ appid: game.appid, name: game.name, genres: game.genres, offCatalog: true }} />}
          {eligible && <SaveButton game={game} />}
          <ShareButton game={game} />
          {eligible && (
          <Pressable
            style={styles.action}
            onPress={() => { if (!inCart) addToCart(game); }}
            accessibilityRole="button"
            accessibilityLabel={inCart ? copy.inCart : copy.addToCart}
            hitSlop={8}
          >
            <Ionicons name={inCart ? 'cart' : 'cart-outline'} size={26} color={inCart ? '#a4d007' : '#fff'} />
          </Pressable>)}
        </View>
      )}
    </View>
  );
}

export const StoreGameItem = memo(StoreGameItemImpl);

const styles = StyleSheet.create({
  item: { width: '100%', backgroundColor: '#000', overflow: 'hidden', justifyContent: 'center' },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.55)' },
  cover: { width: '100%', height: 220, backgroundColor: '#111' },
  info: { position: 'absolute', left: 16, right: 80, bottom: 0, gap: 8 },
  name: { color: '#fff', fontSize: 22, fontWeight: '700' },
  status: { color: '#fff', fontSize: 16, fontWeight: '600' },
  steam: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, backgroundColor: '#a4d007' },
  steamText: { color: '#000', fontSize: 15, fontWeight: '700' },
  actions: { position: 'absolute', right: 12, alignItems: 'center', gap: 18 },
  action: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
});
