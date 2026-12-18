import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { formatCount } from '../format';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { useComments, type CommentTarget } from '../social/CommentsProvider';

/** Speech bubble with the comment count that opens the comments sheet. `rail` is the round side button; `tile` is the square icon button on the details page (count under the icon). */
export function CommentButton({ game, variant = 'rail', style }: { game: CommentTarget; variant?: 'rail' | 'tile'; style?: StyleProp<ViewStyle> }) {
  const copy = useCopy();
  const { settings } = useSettings();
  const comments = useComments();
  const n = comments.countFor(game);
  const count = n === null ? null : formatCount(n, settings.language);
  return (
    <Pressable
      style={[variant === 'rail' ? styles.rail : styles.tile, style]}
      onPress={() => comments.open(game)}
      accessibilityRole="button"
      accessibilityLabel={copy.comments}
      hitSlop={8}
    >
      <Ionicons name="chatbubble-outline" size={variant === 'rail' ? 22 : 20} color="#fff" />
      {count !== null && <Text style={variant === 'rail' ? styles.railCount : styles.tileCount}>{count}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rail: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  railCount: { color: '#fff', fontSize: 11, fontWeight: '600', marginTop: -2 },
  tile: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
  tileCount: { color: '#fff', fontSize: 10, fontWeight: '600' },
});
