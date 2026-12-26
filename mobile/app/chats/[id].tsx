import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReadySession } from '../../src/auth/AuthProvider';
import { ActionMenu, type MenuSpec } from '../../src/components/ActionMenu';
import { Avatar } from '../../src/components/Avatar';
import { ChatBubble } from '../../src/components/ChatBubble';
import { ChatLoadError } from '../../src/components/ChatLoadError';
import { useToast } from '../../src/components/Toast';
import { useReporting } from '../../src/components/useReporting';
import { useCopy } from '../../src/settings/SettingsProvider';
import { isChatMember, MAX_MESSAGE, otherMember, validMessageText, type ChatMessage } from '../../src/social/chat';
import { useChat, useConversation } from '../../src/social/ChatProvider';
import { messageKey } from '../../src/social/reports';
import { useReports } from '../../src/social/ReportsProvider';
import { useMask } from '../../src/social/useMask';

export { ErrorBoundary } from '../../src/components/ScreenError';

const COUNTER_FROM = 900;
const RED = '#ff3b5c';
/** Messages closer than this share one time label. */
const CLUSTER_MS = 5 * 60_000;

export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const chatId = String(id ?? '');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const session = useReadySession();
  const chat = useChat();
  const me = session?.uid ?? '';
  const valid = chat.canChat && isChatMember(chatId, me);
  const conv = useConversation(valid ? chatId : null);
  const mask = useMask();
  const username = valid ? chat.nameOf(otherMember(chatId, me)) : null;
  const name = username === null ? null : mask(username);
  const blocked = chat.blocked(chatId);
  const [draft, setDraft] = useState('');
  const [menu, setMenu] = useState<MenuSpec | null>(null);
  const toast = useToast();
  const { report } = useReporting(setMenu);
  const reports = useReports();
  const reportMessage = (m: ChatMessage) => report({ kind: 'message', chatId, mid: m.id, author: m.from, username: username ?? '', text: m.text });
  const inFlight = useRef(false);
  // Shown as a disabled Send while a message is on its way (the ref guards a double tap before the next render).
  const [sending, setSending] = useState(false);
  // Bumped when the draft stops belonging to this conversation, so a late failure does not bring it back.
  const epoch = useRef(0);
  const length = draft.trim().length;
  const canSend = valid && conv.ready && !blocked && !sending && validMessageText(draft);

  useEffect(() => { epoch.current += 1; setDraft(''); setMenu(null); }, [chatId, me]);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  // A deep link without an account explains why and leaves.
  useEffect(() => {
    if (chat.canChat) return;
    chat.requireAccount();
    if (router.canGoBack()) router.back(); else router.replace('/');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.canChat]);

  const send = () => {
    if (!canSend || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    const text = draft;
    const at = epoch.current;
    // The draft is cleared once the message is shown; a failed one stays as a bubble with Retry, so the text is not restored.
    conv.send(text, () => { if (epoch.current === at) setDraft(''); }).catch(() => {}).finally(() => {
      inFlight.current = false;
      setSending(false);
    });
  };

  const openMenu = () => setMenu({
    title: name ? `@${name}` : '…',
    actions: [blocked
      ? { label: copy.chatUnblock, onPress: () => { chat.setBlocked(chatId, false).catch(() => {}); } }
      : { label: copy.chatBlock, destructive: true, onPress: () => { chat.setBlocked(chatId, true).catch(() => {}); } },
    { label: copy.report, destructive: true, onPress: () => toast.show(copy.chatReportHint) }],
  });

  // Newest first, because the list is inverted (the newest sits at the bottom).
  const data = conv.messages.filter((m) => !reports.hidden(messageKey(chatId, m.id))).reverse();
  const renderItem = ({ item, index }: { item: ChatMessage; index: number }) => {
    const newer = data[index - 1];
    const showTime = !newer || newer.from !== item.from || newer.createdAt - item.createdAt > CLUSTER_MS;
    return <ChatBubble message={item} mine={item.from === me} showTime={showTime} onRetry={conv.retry} onReport={reportMessage} />;
  };

  if (!valid) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <Pressable style={styles.iconButton} onPress={() => router.replace('/chats')} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </Pressable>
          <Text style={styles.title}>{copy.chatTitle}</Text>
        </View>
        <Text style={[styles.stateText, styles.state]}>{copy.chatNotFound}</Text>
        <Pressable style={[styles.unblock, { alignSelf: 'center' }]} onPress={() => router.replace('/chats')} accessibilityRole="button" accessibilityLabel={copy.chatTitle}>
          <Text style={styles.unblockText}>{copy.chatTitle}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={styles.header}>
        <Pressable style={styles.iconButton} onPress={goBack} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </Pressable>
        <Avatar name={name ?? '?'} size={32} />
        <Text style={styles.title} numberOfLines={1}>{name ? `@${name}` : '…'}</Text>
        <Pressable style={styles.iconButton} onPress={openMenu} accessibilityRole="button" accessibilityLabel={copy.chatMenu} hitSlop={8}>
          <Ionicons name="ellipsis-horizontal" size={22} color="#fff" />
        </Pressable>
      </View>
      {!conv.ready && !conv.error && <ActivityIndicator style={styles.state} color="#fff" />}
      {conv.error && <ChatLoadError onRetry={conv.reload} />}
      {conv.ready && (
        <FlatList
          testID="chat-list"
          style={styles.list}
          data={data}
          inverted
          keyExtractor={(m) => m.id}
          renderItem={renderItem}
          onEndReached={() => { if (conv.hasOlder) conv.loadOlder(); }}
          onEndReachedThreshold={0.5}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<Text style={[styles.stateText, styles.state, { transform: [{ scaleY: -1 }] }]}>{copy.chatStart(name ?? '…')}</Text>}
        />
      )}
      {blocked ? (
        <View style={[styles.blocked, { paddingBottom: insets.bottom + 8 }]}>
          <Text style={styles.blockedText}>{copy.chatYouBlocked(name ?? '…')}</Text>
          <Pressable style={styles.unblock} onPress={() => { chat.setBlocked(chatId, false).catch(() => {}); }} accessibilityRole="button" accessibilityLabel={copy.chatUnblock}>
            <Text style={styles.unblockText}>{copy.chatUnblock}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ paddingBottom: insets.bottom + 8, paddingHorizontal: 12 }}>
          <View style={styles.composer}>
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={setDraft}
              placeholder={copy.chatInput}
              placeholderTextColor="rgba(255,255,255,0.5)"
              multiline
              editable={conv.ready}
            />
            <Pressable
              style={[styles.send, !canSend && styles.sendOff]}
              onPress={send}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel={copy.chatSend}
              accessibilityState={{ disabled: !canSend }}
            >
              <Text style={styles.sendText}>{copy.chatSend}</Text>
            </Pressable>
          </View>
          {length >= COUNTER_FROM && (
            <Text style={[styles.counter, length > MAX_MESSAGE && styles.counterOver]}>{`${length}/${MAX_MESSAGE}`}</Text>
          )}
        </View>
      )}
      <ActionMenu menu={menu} onClose={() => setMenu(null)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 56 },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  title: { flex: 1, color: '#fff', fontSize: 17, fontWeight: '700' },
  list: { flex: 1 },
  state: { paddingVertical: 32, alignItems: 'center' },
  stateText: { color: 'rgba(255,255,255,0.7)', fontSize: 15, textAlign: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingTop: 6 },
  input: { flex: 1, maxHeight: 96, color: '#fff', fontSize: 15, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' },
  send: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: '#a4d007' },
  sendOff: { opacity: 0.4 },
  sendText: { color: '#000', fontSize: 15, fontWeight: '700' },
  counter: { color: 'rgba(255,255,255,0.6)', fontSize: 12, textAlign: 'right', paddingTop: 4 },
  counterOver: { color: RED },
  blocked: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingTop: 12 },
  blockedText: { flex: 1, color: 'rgba(255,255,255,0.7)', fontSize: 14 },
  unblock: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.18)' },
  unblockText: { color: '#fff', fontSize: 14, fontWeight: '600' },
});
