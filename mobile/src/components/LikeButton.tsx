import { Ionicons } from '@expo/vector-icons';
import type { CatalogGame } from '@shared/catalog';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { formatCount } from '../format';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { useLikes } from '../social/LikesProvider';

const RED = '#ff3b5c';

/** Heart with the like count. `rail` is the round side button (count under the icon); `row` sits beside Save on the details page. */
export function LikeButton({ game, variant = 'rail', style, onPress, filled }: {
  game: CatalogGame;
  variant?: 'rail' | 'row';
  style?: StyleProp<ViewStyle>;
  /** Replaces the plain like (the feed heart also marks «Interested» in Discover). */
  onPress?(): void;
  /** Replaces the liked state for the icon and label; the count is the like count either way. */
  filled?: boolean;
}) {
  const copy = useCopy();
  const { settings } = useSettings();
  const likes = useLikes();
  const liked = filled ?? likes.isLiked(game.appid);
  const count = formatCount(likes.count(game), settings.language);
  return (
    <Pressable
      style={[variant === 'rail' ? styles.rail : styles.row, style]}
      onPress={onPress ?? (() => likes.toggle(game))}
      accessibilityRole="button"
      accessibilityLabel={liked ? copy.unlike : copy.like}
      accessibilityState={{ selected: liked }}
      hitSlop={8}
    >
      <Ionicons name={liked ? 'heart' : 'heart-outline'} size={variant === 'rail' ? 24 : 22} color={liked ? RED : '#fff'} />
      <Text style={variant === 'rail' ? styles.railCount : styles.rowCount}>{count}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rail: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  railCount: { color: '#fff', fontSize: 11, fontWeight: '600', marginTop: -2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 14, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)' },
  rowCount: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
