import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatCount } from '../format';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { PENDING, relativeTime, type CommentItem } from '../social/comments';
import type { ThreadApi } from '../social/CommentsProvider';
import { REPORTS_TO_FOLD } from '../social/reports';
import { useMask } from '../social/useMask';
import { colors, white } from '../theme';
import { Avatar } from './Avatar';

/** The comment a reply is being written to. */
export interface Replying { id: string; name: string }

interface RowProps {
  item: CommentItem;
  thread: ThreadApi;
  me: string | null;
  onReply?(c: Replying): void;
  onDelete(item: CommentItem): void;
  /** The options of someone else's comment. */
  onOptions(item: CommentItem): void;
  /** Opened by hand although it is folded for its reports. */
  unfolded: boolean;
  onUnfold(id: string): void;
}

/** One comment or reply; a deleted one keeps only its placeholder (and, for a comment, its replies). */
export function CommentRow({ item, thread, me, onReply, onDelete, onOptions, unfolded, onUnfold }: RowProps) {
  const copy = useCopy();
  const mask = useMask();
  const { settings } = useSettings();
  const pending = item.id.startsWith(PENDING);
  const own = me !== null && item.uid === me && !pending;
  if (item.deleted) return <Text style={styles.deleted}>{copy.commentDeleted}</Text>;
  if ((item.reports ?? 0) >= REPORTS_TO_FOLD && !unfolded) {
    return (
      <Pressable onPress={() => onUnfold(item.id)} accessibilityRole="button" accessibilityLabel={copy.commentReported} hitSlop={8}>
        <Text style={styles.deleted}>{copy.commentReported}</Text>
      </Pressable>
    );
  }
  const liked = thread.isLiked(item.id, item.parent);
  const name = mask(item.username);
  const options = pending ? undefined : () => (own ? onDelete(item) : onOptions(item));
  return (
    <Pressable style={styles.row} onLongPress={options} delayLongPress={350} accessible={false}>
      <Avatar name={name} size={32} />
      <View style={styles.body}>
        <View
          testID="comment-content"
          style={styles.content}
          accessible
          accessibilityActions={own ? [{ name: 'delete', label: copy.deleteComment }] : undefined}
          onAccessibilityAction={own ? () => onDelete(item) : undefined}
        >
          <View style={styles.meta}>
            <Text style={styles.name}>{`@${name}`}</Text>
            <Text style={styles.time}>{pending ? copy.timeNow : relativeTime(item.createdAt, Date.now(), settings.language)}</Text>
          </View>
          <Text style={styles.text}>{mask(item.text)}</Text>
        </View>
        {!pending && (
          <View style={styles.actions}>
            {onReply && (
              <Pressable
                onPress={() => onReply({ id: item.id, name })}
                accessibilityRole="button"
                accessibilityLabel={copy.reply}
                hitSlop={8}
              >
                <Text style={styles.action}>{copy.reply}</Text>
              </Pressable>
            )}
            <Pressable onPress={options} accessibilityRole="button" accessibilityLabel={copy.commentOptions} hitSlop={8}>
              <Ionicons name="ellipsis-horizontal" size={18} color={white(0.6)} />
            </Pressable>
          </View>
        )}
      </View>
      {!pending && (
        <Pressable
          style={styles.heart}
          onPress={() => thread.toggleLike(item.id, item.parent)}
          accessibilityRole="button"
          accessibilityLabel={liked ? copy.unlike : copy.like}
          accessibilityState={{ selected: liked }}
          hitSlop={8}
        >
          <Ionicons name={liked ? 'heart' : 'heart-outline'} size={18} color={liked ? colors.heart : colors.white} />
          {item.likes > 0 && <Text style={styles.likes}>{formatCount(item.likes, settings.language)}</Text>}
        </Pressable>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, paddingVertical: 10 },
  body: { flex: 1, gap: 4 },
  content: { gap: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  meta: { flexDirection: 'row', gap: 8, alignItems: 'baseline' },
  name: { color: colors.white, fontSize: 13, fontWeight: '700' },
  time: { color: white(0.5), fontSize: 12 },
  text: { color: colors.white, fontSize: 15 },
  action: { color: white(0.6), fontSize: 13, fontWeight: '600', paddingVertical: 4 },
  deleted: { color: white(0.5), fontSize: 14, fontStyle: 'italic', paddingVertical: 10 },
  heart: { alignItems: 'center', minWidth: 28, gap: 2 },
  likes: { color: colors.white, fontSize: 11 },
});
