import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, FlatList, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReadySession } from '../auth/AuthProvider';
import { formatCount } from '../format';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { MAX_COMMENT, relativeTime, validCommentText, type CommentItem } from '../social/comments';
import { useCommentThread, useComments, type ThreadApi } from '../social/CommentsProvider';
import { ActionMenu, type MenuSpec } from './ActionMenu';

const RED = '#ff3b5c';
const COUNTER_FROM = 450;
const PENDING = 'pending:';
const CLOSE_DRAG = 80;
const CLOSE_VELOCITY = 0.5;

/** A downward drag past 80 px, or a release faster than 0.5 px/ms, closes the sheet. */
export function shouldCloseSheet(dy: number, vy: number): boolean {
  return dy > CLOSE_DRAG || vy > CLOSE_VELOCITY;
}

interface Replying { id: string; name: string }

interface RowProps {
  item: CommentItem;
  thread: ThreadApi;
  me: string | null;
  onReply?(c: Replying): void;
  onDelete(item: CommentItem): void;
}

/** One comment or reply; a deleted one keeps only its placeholder (and, for a comment, its replies). */
function Row({ item, thread, me, onReply, onDelete }: RowProps) {
  const copy = useCopy();
  const { settings } = useSettings();
  const pending = item.id.startsWith(PENDING);
  const own = me !== null && item.uid === me && !pending;
  if (item.deleted) return <Text style={styles.deleted}>{copy.commentDeleted}</Text>;
  const liked = thread.isLiked(item.id, item.parent);
  return (
    <Pressable style={styles.row} onLongPress={own ? () => onDelete(item) : undefined} delayLongPress={350}>
      <View style={styles.body}>
        <View style={styles.meta}>
          <Text style={styles.name}>{`@${item.username}`}</Text>
          <Text style={styles.time}>{pending ? copy.timeNow : relativeTime(item.createdAt, Date.now(), settings.language)}</Text>
        </View>
        <Text style={styles.text}>{item.text}</Text>
        {!pending && onReply && (
          <Pressable onPress={() => onReply({ id: item.id, name: item.username })} accessibilityRole="button" accessibilityLabel={copy.reply} hitSlop={8}>
            <Text style={styles.action}>{copy.reply}</Text>
          </Pressable>
        )}
      </View>
      {!pending && (
        <Pressable style={styles.heart} onPress={() => thread.toggleLike(item.id, item.parent)} accessibilityRole="button" accessibilityLabel={liked ? copy.unlike : copy.like} accessibilityState={{ selected: liked }} hitSlop={8}>
          <Ionicons name={liked ? 'heart' : 'heart-outline'} size={18} color={liked ? RED : '#fff'} />
          {item.likes > 0 && <Text style={styles.likes}>{formatCount(item.likes, settings.language)}</Text>}
        </Pressable>
      )}
    </Pressable>
  );
}

/** Bottom sheet with the comments of the targeted game. Mounted once; the video behind keeps playing. */
export function CommentsSheet() {
  const copy = useCopy();
  const insets = useSafeAreaInsets();
  const session = useReadySession();
  const { target, close } = useComments();
  const thread = useCommentThread(target);
  const [draft, setDraft] = useState('');
  const [replying, setReplying] = useState<Replying | null>(null);
  const [menu, setMenu] = useState<MenuSpec | null>(null);
  const me = session && !session.anonymous ? session.uid : null;
  const ready = thread.status === 'ready';
  const canSend = ready && !thread.posting && validCommentText(draft);

  const slide = useRef(new Animated.Value(0)).current;
  // Bumped whenever the draft stops belonging to what is on screen, so a late failure does not bring it back.
  const draftEpoch = useRef(0);
  const appid = target?.appid ?? null;
  useEffect(() => {
    draftEpoch.current += 1;
    setDraft('');
    setReplying(null);
    setMenu(null);
  }, [appid]);

  const dismiss = () => { draftEpoch.current += 1; setMenu(null); setReplying(null); setDraft(''); slide.setValue(0); close(); };
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, g) => g.dy > 4,
    onPanResponderMove: (_, g) => slide.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (shouldCloseSheet(g.dy, g.vy)) dismissRef.current();
      else Animated.spring(slide, { toValue: 0, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => Animated.spring(slide, { toValue: 0, useNativeDriver: true }).start(),
  })).current;

  const send = () => {
    if (!canSend) return;
    const text = draft;
    const reply = replying;
    const parent = reply?.id ?? null;
    const epoch = draftEpoch.current;
    // The draft only goes once the post is really under way; if it then fails it comes back unless the user typed something else.
    thread.post(text, parent, () => {
      setDraft('');
      setReplying(null);
      if (parent !== null && !thread.repliesShown(parent)) thread.toggleReplies(parent);
    }).then((outcome) => {
      if (outcome !== 'failed' || draftEpoch.current !== epoch) return;
      setDraft((d) => (d === '' ? text : d));
      setReplying((r) => r ?? reply);
    }, () => {});
  };
  // Tapping the field without an account explains why, instead of letting the person type text that cannot be sent.
  const onFocus = () => {
    if (thread.canWrite) return;
    Keyboard.dismiss();
    thread.post('', replying?.id ?? null).catch(() => {});
  };
  const askDelete = (item: CommentItem) => setMenu({
    title: copy.deleteComment,
    message: copy.deleteCommentConfirm,
    actions: [{ label: copy.deleteComment, destructive: true, onPress: () => thread.remove(item.id, item.parent) }],
  });

  const renderItem = ({ item }: { item: CommentItem }) => {
    const replies = thread.repliesOf(item.id);
    const shown = thread.repliesShown(item.id);
    const remaining = Math.max(1, item.replies - replies.length);
    return (
      <View>
        <Row item={item} thread={thread} me={me} onReply={setReplying} onDelete={askDelete} />
        {shown && replies.map((r) => (
          <View key={r.id} style={styles.reply}><Row item={r} thread={thread} me={me} onDelete={askDelete} /></View>
        ))}
        {shown && thread.hasMoreReplies(item.id) && (
          <Pressable style={styles.reply} onPress={() => thread.loadMoreReplies(item.id)} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.action}>{copy.viewReplies(remaining)}</Text>
          </Pressable>
        )}
        {item.replies > 0 && !shown && (
          <Pressable style={styles.reply} onPress={() => thread.toggleReplies(item.id)} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.action}>{copy.viewReplies(item.replies)}</Text>
          </Pressable>
        )}
        {shown && (
          <Pressable style={styles.reply} onPress={() => thread.toggleReplies(item.id)} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.action}>{copy.hideReplies}</Text>
          </Pressable>
        )}
      </View>
    );
  };

  return (
    <Modal visible={target !== null} transparent animationType="slide" onRequestClose={dismiss}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.fill} onPress={dismiss} accessibilityLabel={copy.close} />
        <Animated.View style={[styles.sheet, { paddingBottom: insets.bottom + 8, transform: [{ translateY: slide }] }]}>
          <View style={styles.handleZone} {...pan.panHandlers} testID="comments-handle" accessibilityLabel={copy.close}>
            <View style={styles.handle} />
          </View>
          <View style={styles.header}>
            <Text style={styles.title}>{copy.commentsTitle(thread.count)}</Text>
            <Pressable onPress={dismiss} accessibilityRole="button" accessibilityLabel={copy.close} hitSlop={8}>
              <Ionicons name="close" size={24} color="#fff" />
            </Pressable>
          </View>
          {thread.status === 'loading' && <ActivityIndicator style={styles.state} color="#fff" />}
          {thread.status === 'error' && (
            <View style={styles.state}>
              <Text style={styles.stateText}>{copy.commentsError}</Text>
              <Pressable style={styles.retry} onPress={thread.retry} accessibilityRole="button" accessibilityLabel={copy.retry}>
                <Text style={styles.retryText}>{copy.retry}</Text>
              </Pressable>
            </View>
          )}
          {ready && (
            <FlatList
              testID="comments-list"
              style={styles.list}
              data={thread.items}
              keyExtractor={(c) => c.id}
              renderItem={renderItem}
              onEndReached={() => { if (thread.hasMore) thread.loadMore(); }}
              onEndReachedThreshold={0.5}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={[styles.stateText, styles.state]}>{copy.commentsEmpty}</Text>}
            />
          )}
          {replying && (
            <View style={styles.banner}>
              <Text style={styles.bannerText} numberOfLines={1}>{copy.replyingTo(replying.name)}</Text>
              <Pressable onPress={() => setReplying(null)} accessibilityRole="button" accessibilityLabel={copy.cancel} hitSlop={8}>
                <Ionicons name="close" size={18} color="#fff" />
              </Pressable>
            </View>
          )}
          <View style={styles.composer}>
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={setDraft}
              placeholder={copy.addComment}
              placeholderTextColor="rgba(255,255,255,0.5)"
              multiline
              editable={ready}
              onFocus={onFocus}
            />
            <Pressable
              style={[styles.send, !canSend && styles.sendOff]}
              onPress={send}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel={copy.send}
              accessibilityState={{ disabled: !canSend }}
            >
              <Text style={styles.sendText}>{copy.send}</Text>
            </Pressable>
          </View>
          {draft.length >= COUNTER_FROM && (
            <Text style={[styles.counter, draft.length > MAX_COMMENT && styles.counterOver]}>{`${draft.length}/${MAX_COMMENT}`}</Text>
          )}
        </Animated.View>
        <ActionMenu menu={menu} onClose={() => setMenu(null)} />
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: { height: '70%', backgroundColor: '#1a1a1a', borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 16, paddingTop: 12 },
  handleZone: { alignItems: 'center', paddingVertical: 6, marginTop: -6 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 8 },
  title: { color: '#fff', fontSize: 17, fontWeight: '700' },
  list: { flex: 1 },
  state: { paddingVertical: 32, alignItems: 'center', gap: 12 },
  stateText: { color: 'rgba(255,255,255,0.7)', fontSize: 15, textAlign: 'center' },
  retry: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)' },
  retryText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 12, paddingVertical: 10 },
  reply: { paddingLeft: 28 },
  body: { flex: 1, gap: 4 },
  meta: { flexDirection: 'row', gap: 8, alignItems: 'baseline' },
  name: { color: '#fff', fontSize: 13, fontWeight: '700' },
  time: { color: 'rgba(255,255,255,0.5)', fontSize: 12 },
  text: { color: '#fff', fontSize: 15 },
  action: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '600', paddingVertical: 4 },
  deleted: { color: 'rgba(255,255,255,0.5)', fontSize: 14, fontStyle: 'italic', paddingVertical: 10 },
  heart: { alignItems: 'center', minWidth: 28, gap: 2 },
  likes: { color: '#fff', fontSize: 11 },
  banner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  bannerText: { color: 'rgba(255,255,255,0.7)', fontSize: 13, flex: 1 },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingTop: 6 },
  input: { flex: 1, maxHeight: 96, color: '#fff', fontSize: 15, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' },
  send: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: '#a4d007' },
  sendOff: { opacity: 0.4 },
  sendText: { color: '#000', fontSize: 15, fontWeight: '700' },
  counter: { color: 'rgba(255,255,255,0.6)', fontSize: 12, textAlign: 'right', paddingTop: 4 },
  counterOver: { color: RED },
});
