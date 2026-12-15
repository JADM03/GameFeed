import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';
import { formatCount } from '../format';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { useComments, type CommentTarget } from '../social/CommentsProvider';

/** Speech bubble with the comment count that opens the comments sheet. `rail` is the round side button; `row` sits beside Save on the details page. */
export function CommentButton({ game, variant = 'rail', style }: { game: CommentTarget; variant?: 'rail' | 'row'; style?: StyleProp<ViewStyle> }) {
  const copy = useCopy();
  const { settings } = useSettings();
  const comments = useComments();
  const n = comments.countFor(game);
  const count = n === null ? null : formatCount(n, settings.language);
  return (
    <Pressable
      style={[variant === 'rail' ? styles.rail : styles.row, style]}
      onPress={() => comments.open(game)}
      accessibilityRole="button"
      accessibilityLabel={copy.comments}
      hitSlop={8}
    >
      <Ionicons name="chatbubble-outline" size={22} color="#fff" />
      {variant === 'rail'
        ? count !== null && <Text style={styles.railCount}>{count}</Text>
        : <Text style={styles.rowCount}>{count === null ? copy.comments : `${copy.comments} (${count})`}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rail: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  railCount: { color: '#fff', fontSize: 11, fontWeight: '600', marginTop: -2 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 14, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)' },
  rowCount: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
