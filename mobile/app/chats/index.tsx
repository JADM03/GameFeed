import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { accountGate } from '../../src/auth/account';
import { useReadySession } from '../../src/auth/AuthProvider';
import { Avatar } from '../../src/components/Avatar';
import { ChatLoadError } from '../../src/components/ChatLoadError';
import { useCopy, useSettings } from '../../src/settings/SettingsProvider';
import { isUnread, type ChatSummary } from '../../src/social/chat';
import { useChat } from '../../src/social/ChatProvider';
import { relativeTime } from '../../src/social/comments';
import { useMask } from '../../src/social/useMask';

export { ErrorBoundary } from '../../src/components/ScreenError';

export default function ChatInbox() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const { settings } = useSettings();
  const mask = useMask();
  const session = useReadySession();
  const chat = useChat();
  const me = session?.uid ?? '';
  // Nothing until the first load; an error (shown above the list) never claims there are no conversations.
  const empty = !chat.canChat ? (accountGate(session) === 'verify' ? copy.chatNeedsVerify : copy.chatNeedsAccount) : chat.inboxReady && !chat.inboxError ? copy.chatEmpty : null;
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const renderItem = ({ item }: { item: ChatSummary }) => {
    const name = mask(chat.nameOf(item.other) ?? '');
    const label = name ? `@${name}` : '…';
    const unread = isUnread(item, me);
    const preview = item.lastKind === 'game' ? copy.chatGamePreview(item.lastText) : mask(item.lastText);
    return (
      <Pressable style={styles.row} onPress={() => router.push(`/chats/${item.id}`)} accessibilityRole="button" accessibilityLabel={unread ? `${label}, ${copy.chatUnreadLabel}` : label}>
        <Avatar name={name || '?'} size={44} />
        <View style={styles.body}>
          <View style={styles.meta}>
            <Text style={styles.name} numberOfLines={1}>{label}</Text>
            <Text style={styles.time}>{relativeTime(item.lastAt, Date.now(), settings.language)}</Text>
          </View>
          <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>{preview}</Text>
        </View>
        {unread && <View style={styles.dot} testID="chat-unread-dot" />}
      </Pressable>
    );
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable style={styles.iconButton} onPress={goBack} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </Pressable>
        <Text style={styles.title}>{copy.chatTitle}</Text>
        {chat.canChat && (
          <Pressable style={styles.newButton} onPress={() => router.push('/chats/new')} accessibilityRole="button" accessibilityLabel={copy.chatNew}>
            <Text style={styles.newText}>{copy.chatNew}</Text>
          </Pressable>
        )}
      </View>
      {chat.canChat && chat.inboxError && <ChatLoadError onRetry={chat.retryInbox} />}
      <FlatList
        data={chat.canChat ? chat.inbox : []}
        keyExtractor={(c) => c.id}
        renderItem={renderItem}
        contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
        ListEmptyComponent={empty === null ? undefined : <Text style={styles.empty}>{empty}</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 56 },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  title: { flex: 1, color: '#fff', fontSize: 20, fontWeight: '700' },
  newButton: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#a4d007' },
  newText: { color: '#000', fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  body: { flex: 1, gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  name: { flex: 1, color: '#fff', fontSize: 15, fontWeight: '700' },
  time: { color: 'rgba(255,255,255,0.5)', fontSize: 12 },
  preview: { color: 'rgba(255,255,255,0.6)', fontSize: 14 },
  previewUnread: { color: '#fff', fontWeight: '600' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#a4d007' },
  empty: { color: 'rgba(255,255,255,0.7)', fontSize: 15, textAlign: 'center', paddingVertical: 48 },
});
