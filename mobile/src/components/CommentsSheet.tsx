import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, BackHandler, FlatList, Keyboard, KeyboardAvoidingView, PanResponder, Platform, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isFullAccount } from '../auth/account';
import { useReadySession } from '../auth/AuthProvider';
import { formatCount } from '../format';
import { useOverlayOpen } from '../feed/overlays';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { MAX_COMMENT, relativeTime, validCommentText, type CommentItem } from '../social/comments';
import { useCommentThread, useComments, type ThreadApi } from '../social/CommentsProvider';
import { useChat } from '../social/ChatProvider';
import { commentKey, REPORTS_TO_FOLD } from '../social/reports';
import { useReports } from '../social/ReportsProvider';
import { useMask } from '../social/useMask';
import { ActionMenu, type MenuSpec } from './ActionMenu';
import { Avatar } from './Avatar';
import { useReporting } from './useReporting';

const RED = '#ff3b5c';
const COUNTER_FROM = 450;
const PENDING = 'pending:';
const CLOSE_DRAG = 80;
const CLOSE_VELOCITY = 0.5;
const SLIDE_MS = 250;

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
  /** The options of someone else's comment. */
  onOptions(item: CommentItem): void;
  /** Opened by hand although it is folded for its reports. */
  unfolded: boolean;
  onUnfold(id: string): void;
}

/** One comment or reply; a deleted one keeps only its placeholder (and, for a comment, its replies). */
function Row({ item, thread, me, onReply, onDelete, onOptions, unfolded, onUnfold }: RowProps) {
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
              <Pressable onPress={() => onReply({ id: item.id, name })} accessibilityRole="button" accessibilityLabel={copy.reply} hitSlop={8}>
                <Text style={styles.action}>{copy.reply}</Text>
              </Pressable>
            )}
            <Pressable onPress={options} accessibilityRole="button" accessibilityLabel={copy.commentOptions} hitSlop={8}>
              <Ionicons name="ellipsis-horizontal" size={18} color="rgba(255,255,255,0.6)" />
            </Pressable>
          </View>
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

/**
 * Bottom sheet with the comments of the targeted game. Mounted once; the video behind keeps playing.
 * It is a plain overlay, not a native modal window, so toasts and the username prompt can show above it.
 */
export function CommentsSheet() {
  const copy = useCopy();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const session = useReadySession();
  const { target, close, countFor } = useComments();
  const thread = useCommentThread(target);
  const [draft, setDraft] = useState('');
  const [replying, setReplying] = useState<Replying | null>(null);
  const [menu, setMenu] = useState<MenuSpec | null>(null);
  const { report, block } = useReporting(setMenu);
  const reports = useReports();
  const chat = useChat();
  const mask = useMask();
  const [unfolded, setUnfolded] = useState<string[]>([]);
  const me = session && isFullAccount(session) ? session.uid : null;
  const ready = thread.status === 'ready';
  const canSend = ready && thread.canWrite && !thread.posting && validCommentText(draft);
  const length = draft.trim().length;
  // The catalog's number until this sheet has read the live one.
  const count = ready ? thread.count : (target ? countFor(target) : null) ?? thread.count;

  const isOpen = target !== null;
  useOverlayOpen(isOpen);
  // Stays mounted while it slides down after closing.
  const [mounted, setMounted] = useState(isOpen);
  // 0 is up, 1 is below the screen.
  const enter = useRef(new Animated.Value(1)).current;
  const slide = useRef(new Animated.Value(0)).current;
  // Bumped whenever the draft stops belonging to what is on screen, so a late failure does not bring it back.
  const draftEpoch = useRef(0);
  const appid = target?.appid ?? null;
  // A new game, or another signed-in user (signing out included), starts with an empty field.
  useEffect(() => {
    draftEpoch.current += 1;
    setDraft('');
    setReplying(null);
    setMenu(null);
    setUnfolded([]);
  }, [appid, me]);

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      slide.setValue(0);
      Animated.timing(enter, { toValue: 0, duration: SLIDE_MS, useNativeDriver: true }).start();
    } else {
      Animated.timing(enter, { toValue: 1, duration: SLIDE_MS, useNativeDriver: true }).start(({ finished }) => { if (finished) setMounted(false); });
    }
  }, [isOpen, enter, slide]);

  const dismiss = () => { draftEpoch.current += 1; setMenu(null); setReplying(null); setDraft(''); close(); };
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

  // Android's back button closes the sheet instead of leaving the screen behind it.
  useEffect(() => {
    if (!isOpen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { dismissRef.current(); return true; });
    return () => sub.remove();
  }, [isOpen]);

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
  // «Reply» without an account goes through the same gate instead of opening the banner.
  const onReply = (c: Replying) => {
    if (!thread.canWrite) { thread.post('', c.id).catch(() => {}); return; }
    setReplying(c);
  };
  const askDelete = (item: CommentItem) => setMenu({
    title: copy.deleteComment,
    message: copy.deleteCommentConfirm,
    actions: [{ label: copy.deleteComment, destructive: true, onPress: () => thread.remove(item.id, item.parent) }],
  });

  const askOptions = (item: CommentItem) => setMenu({
    title: `@${mask(item.username)}`,
    actions: [
      {
        label: copy.report,
        destructive: true,
        onPress: () => report({
          kind: 'comment', appid: appid ?? 0, cid: item.parent ?? item.id, rid: item.parent === null ? '' : item.id,
          author: item.uid, username: item.username, text: item.text,
        }, dismiss),
      },
      { label: copy.chatBlock, destructive: true, onPress: () => { if (reports.canReport(dismiss)) block(item.uid, item.username); } },
    ],
  });
  /** Left out for this person: they reported it or blocked its author. */
  const isShown = (c: CommentItem) => c.uid === me
    || (!reports.hidden(commentKey(appid ?? 0, c.parent ?? c.id, c.parent === null ? '' : c.id)) && !chat.hides(c.uid));
  const rowProps = (item: CommentItem) => ({
    item, thread, me, onDelete: askDelete, onOptions: askOptions, unfolded: unfolded.includes(item.id), onUnfold: (id: string) => setUnfolded((u) => [...u, id]),
  });

  const renderItem = ({ item }: { item: CommentItem }) => {
    const loaded = thread.repliesOf(item.id);
    const replies = loaded.filter(isShown);
    const shown = thread.repliesShown(item.id);
    const remaining = Math.max(1, item.replies - loaded.length);
    return (
      <View>
        <Row {...rowProps(item)} onReply={onReply} />
        {shown && replies.map((r) => (
          <View key={r.id} style={styles.reply}><Row {...rowProps(r)} /></View>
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

  if (!mounted) return null;
  const translateY = Animated.add(enter.interpolate({ inputRange: [0, 1], outputRange: [0, height] }), slide);
  const dim = enter.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  return (
    <View style={[styles.overlay, { pointerEvents: isOpen ? 'box-none' : 'none' }]} testID="comments-overlay" accessibilityViewIsModal={isOpen}>
      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: dim }]}>
          <Pressable style={styles.fill} onPress={dismiss} accessibilityRole="button" accessibilityLabel={copy.close} />
        </Animated.View>
        <View style={[styles.fill, styles.passThrough]} />
        <Animated.View style={[styles.sheet, { paddingBottom: insets.bottom + 8, transform: [{ translateY }] }]}>
          <View style={styles.handleZone} {...pan.panHandlers} testID="comments-handle" accessibilityLabel={copy.close}>
            <View style={styles.handle} />
          </View>
          <View style={styles.header}>
            <Text style={styles.title}>{copy.commentsTitle(count)}</Text>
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
              data={thread.items.filter(isShown)}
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
          {length >= COUNTER_FROM && (
            <Text style={[styles.counter, length > MAX_COMMENT && styles.counterOver]}>{`${length}/${MAX_COMMENT}`}</Text>
          )}
        </Animated.View>
        <ActionMenu menu={menu} onClose={() => setMenu(null)} />
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  // Above the screens, below the offline screen and the toast (both zIndex 1000).
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 500, elevation: 500 },
  fill: { flex: 1 },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.5)' },
  passThrough: { pointerEvents: 'none' },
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
  content: { gap: 4 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 16 },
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
