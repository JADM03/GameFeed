import { Ionicons } from '@expo/vector-icons';
import type { CatalogGame, PriceEntry } from '@shared/catalog';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMoney } from '../format';
import { useCopy } from '../settings/SettingsProvider';
import { FullScreenButton } from './FullScreenButton';
import { CommentButton } from './CommentButton';
import { LikeButton } from './LikeButton';
import { SaveButton } from './SaveButton';
import { ShareButton } from './ShareButton';

interface Props {
  game: CatalogGame;
  price?: PriceEntry;
  currency: string;
  muted: boolean;
  onToggleMute(): void;
  onInfo(): void;
  /** Shown next to the sound button when there is a player to enlarge. */
  onFullScreen?(): void;
  /** Discover only: the answer buttons shown above Save. */
  answers?: { interested: boolean; onNotInterested(): void; onInterested(): void };
}

const MAX_GENRES = 3;
/** Clear of the timeline band that sits on the safe area (28 pt tall), plus a little air. */
const INFO_LIFT = 32;

/** Price line shared by the feed overlay and the details screen. */
export function PriceLine({ game, price, currency, size = 'md' }: { game: CatalogGame; price?: PriceEntry; currency: string; size?: 'md' | 'lg' }) {
  const copy = useCopy();
  const big = size === 'lg' ? styles.big : null;
  if (game.comingSoon) return <Text style={[styles.price, big]}>{copy.comingSoon}</Text>;
  if (game.isFree) return <Text style={[styles.price, big]}>{copy.free}</Text>;
  if (!price) return null;
  const discounted = price.discountPercent > 0;
  return (
    <View style={styles.priceRow}>
      {discounted && <Text style={styles.badge}>{`-${price.discountPercent}%`}</Text>}
      {discounted && <Text style={styles.initial}>{formatMoney(price.initial, currency)}</Text>}
      <Text style={[styles.price, big]}>{price.formatted}</Text>
    </View>
  );
}

export function GameOverlay({ game, price, currency, muted, onToggleMute, onInfo, onFullScreen, answers }: Props) {
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  return (
    <View style={[StyleSheet.absoluteFill, styles.passThrough]}>
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.85)']} style={styles.gradient} />
      <View style={[styles.info, { paddingBottom: insets.bottom + INFO_LIFT }]}>
        <Text style={styles.name} numberOfLines={2}>{game.name}</Text>
        <PriceLine game={game} price={price} currency={currency} />
        {game.genres.length > 0 && (
          <View style={styles.genres}>
            {game.genres.slice(0, MAX_GENRES).map((g) => <Text key={g} style={styles.genre}>{g}</Text>)}
          </View>
        )}
        {game.releaseDateRaw !== '' && <Text style={styles.date}>{game.releaseDateRaw}</Text>}
      </View>
      <View style={[styles.actions, { bottom: insets.bottom + INFO_LIFT }]}>
        {answers && (
          <>
            <Pressable style={styles.action} onPress={answers.onNotInterested} accessibilityRole="button" accessibilityLabel={copy.notInterested} hitSlop={8}>
              <Ionicons name="close-circle-outline" size={30} color="#fff" />
            </Pressable>
            <Pressable
              style={styles.action}
              onPress={answers.onInterested}
              accessibilityRole="button"
              accessibilityLabel={copy.interested}
              accessibilityState={{ selected: answers.interested }}
              hitSlop={8}
            >
              <Ionicons name={answers.interested ? 'heart' : 'heart-outline'} size={26} color={answers.interested ? '#a4d007' : '#fff'} />
            </Pressable>
          </>
        )}
        <LikeButton game={game} />
        <CommentButton game={game} />
        <SaveButton game={game} />
        <ShareButton game={game} />
        <Pressable style={styles.action} onPress={onToggleMute} accessibilityRole="button" accessibilityLabel={muted ? copy.soundOff : copy.soundOn} hitSlop={8}>
          <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={26} color="#fff" />
        </Pressable>
        {onFullScreen && <FullScreenButton style={styles.action} onPress={onFullScreen} />}
        <Pressable style={styles.action} onPress={onInfo} accessibilityRole="button" accessibilityLabel={copy.gameDetails} hitSlop={8}>
          <Ionicons name="information-circle-outline" size={28} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 3 };

const styles = StyleSheet.create({
  passThrough: { pointerEvents: 'box-none' },
  gradient: { pointerEvents: 'none', position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%' },
  info: { pointerEvents: 'none', position: 'absolute', left: 16, right: 80, bottom: 0, gap: 6 },
  name: { color: '#fff', fontSize: 22, fontWeight: '700', ...shadow },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  price: { color: '#fff', fontSize: 17, fontWeight: '600', ...shadow },
  big: { fontSize: 20 },
  initial: { color: 'rgba(255,255,255,0.7)', fontSize: 14, textDecorationLine: 'line-through' },
  badge: { color: '#000', backgroundColor: '#a4d007', fontSize: 13, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, overflow: 'hidden' },
  genres: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  genre: { color: '#fff', fontSize: 12, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' },
  date: { color: 'rgba(255,255,255,0.8)', fontSize: 13, ...shadow },
  actions: { pointerEvents: 'box-none', position: 'absolute', right: 12, alignItems: 'center', gap: 18 },
  action: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
});
