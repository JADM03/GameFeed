import { useRouter } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { accountGate } from '../../src/auth/account';
import { useReadySession } from '../../src/auth/AuthProvider';
import { Avatar } from '../../src/components/Avatar';
import { ChatLoadError } from '../../src/components/ChatLoadError';
import { ScreenHeader } from '../../src/components/ScreenHeader';
import { useGoBack } from '../../src/navigation/useGoBack';
import { useCopy, useSettings } from '../../src/settings/SettingsProvider';
import { isUnread, type ChatSummary } from '../../src/social/chat';
import { useChat } from '../../src/social/chatContext';
import { relativeTime } from '../../src/social/comments';
import { useMask } from '../../src/social/useMask';
import { colors, white } from '../../src/theme';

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
  let empty: string | null = null;
  if (!chat.canChat) empty = accountGate(session) === 'verify' ? copy.chatNeedsVerify : copy.chatNeedsAccount;
  else if (chat.inboxReady && !chat.inboxError) empty = copy.chatEmpty;
  const goBack = useGoBack();

  const renderItem = ({ item }: { item: ChatSummary }) => {
    const name = mask(chat.nameOf(item.other) ?? '');
    const label = name ? `@${name}` : chat.gone(item.other) ? copy.chatAccountDeleted : '…';
    const unread = isUnread(item, me);
    const text = item.lastKind === 'game' ? copy.chatGamePreview(item.lastText) : mask(item.lastText);
    // Emptied when its author deletes the account.
    const preview = item.lastText === '' ? copy.chatMessageDeleted : text;
    return (
      <Pressable
        style={styles.row}
        onPress={() => router.push(`/chats/${item.id}`)}
        accessibilityRole="button"
        accessibilityLabel={unread ? `${label}, ${copy.chatUnreadLabel}` : label}
      >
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
      <ScreenHeader title={copy.chatTitle} onBack={goBack}>
        {chat.canChat && (
          <Pressable
            style={styles.newButton}
            onPress={() => router.push('/chats/new')}
            accessibilityRole="button"
            accessibilityLabel={copy.chatNew}
          >
            <Text style={styles.newText}>{copy.chatNew}</Text>
          </Pressable>
        )}
      </ScreenHeader>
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
  screen: { flex: 1, backgroundColor: colors.black },
  newButton: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.accent },
  newText: { color: colors.black, fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  body: { flex: 1, gap: 2 },
  meta: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  name: { flex: 1, color: colors.white, fontSize: 15, fontWeight: '700' },
  time: { color: white(0.5), fontSize: 12 },
  preview: { color: white(0.6), fontSize: 14 },
  previewUnread: { color: colors.white, fontWeight: '600' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
  empty: { color: white(0.7), fontSize: 15, textAlign: 'center', paddingVertical: 48 },
});
