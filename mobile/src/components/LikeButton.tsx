import { Ionicons } from '@expo/vector-icons';
import type { CatalogGame } from '@shared/catalog';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { formatCount } from '../format';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { useLikes } from '../social/LikesProvider';

const RED = '#ff3b5c';

/** Heart with the like count. `rail` is the round side button (count under the icon); `tile` is the square icon button on the details page (count under the icon). */
export function LikeButton({ game, variant = 'rail', style, onPress, filled }: {
  game: CatalogGame;
  variant?: 'rail' | 'tile';
  style?: StyleProp<ViewStyle>;
  /** Replaces the plain like (the feed heart also marks «Interested» in Discover). */
  onPress?(): void;
  /** Replaces the liked state of the icon only (a heart filled by «Interested» is not a like); the label and the count follow the like. */
  filled?: boolean;
}) {
  const copy = useCopy();
  const { settings } = useSettings();
  const likes = useLikes();
  const liked = likes.isLiked(game.appid);
  const shown = filled ?? liked;
  const count = formatCount(likes.count(game), settings.language);
  return (
    <Pressable
      style={[variant === 'rail' ? styles.rail : styles.tile, style]}
      onPress={onPress ?? (() => likes.toggle(game))}
      accessibilityRole="button"
      accessibilityLabel={liked ? copy.unlike : copy.like}
      accessibilityState={{ selected: liked }}
      hitSlop={8}
    >
      <Ionicons name={shown ? 'heart' : 'heart-outline'} size={variant === 'rail' ? 24 : 20} color={shown ? RED : '#fff'} />
      <Text style={variant === 'rail' ? styles.railCount : styles.tileCount}>{count}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rail: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  railCount: { color: '#fff', fontSize: 11, fontWeight: '600', marginTop: -2 },
  tile: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
  tileCount: { color: '#fff', fontSize: 10, fontWeight: '600' },
});
