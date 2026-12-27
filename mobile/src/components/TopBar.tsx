import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCart } from '../cart/CartProvider';
import { useCopy } from '../settings/SettingsProvider';
import { useChat } from '../social/chatContext';
import { black, colors, white } from '../theme';
import { HeaderActions } from './HeaderActions';

export type Tab = 'forYou' | 'discover';

/** Height of the bar below the top safe area; screens that sit under it leave this much room. */
export const TOP_BAR_HEIGHT = 92;

const TABS: Tab[] = ['forYou', 'discover'];

/** Search bar with the chat, saved, cart and settings buttons, and the For you / Discover tabs under it. */
export function TopBar({ tab, onTab }: { tab: Tab; onTab(t: Tab): void }) {
  const copy = useCopy();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { count } = useCart();
  const chat = useChat();
  return (
    <View style={[styles.bar, { paddingTop: insets.top }]} pointerEvents="box-none">
      <View style={styles.row}>
        <Pressable
          style={styles.search}
          onPress={() => router.push('/search')}
          accessibilityRole="button"
          accessibilityLabel={copy.searchPlaceholder}
        >
          <Ionicons name="search" size={18} color={colors.white} />
          <Text style={styles.placeholder} numberOfLines={1}>{copy.searchPlaceholder}</Text>
        </Pressable>
        <HeaderActions
          count={count}
          onSaved={() => router.push('/saved')}
          onCart={() => router.push('/cart')}
          onSettings={() => router.push('/settings')}
          onChat={() => { if (chat.canChat) router.push('/chats'); else chat.requireAccount(); }}
          chatUnread={chat.unread}
        />
      </View>
      <View style={styles.tabs} pointerEvents="box-none">
        {TABS.map((t) => (
          <Pressable
            key={t}
            onPress={() => onTab(t)}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === t }}
            hitSlop={6}
            style={styles.tab}
          >
            <Text style={[styles.tabText, tab === t && styles.tabActive]}>{copy.tabs[t]}</Text>
            {tab === t && <View style={styles.underline} />}
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0 },
  row: { flexDirection: 'row', alignItems: 'center', height: 48, paddingLeft: 12, gap: 8 },
  search: {
    flex: 1, height: 40, borderRadius: 20, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: black(0.45),
  },
  placeholder: { flex: 1, color: white(0.75), fontSize: 15 },
  tabs: { flexDirection: 'row', justifyContent: 'center', gap: 28, height: 44, alignItems: 'center' },
  tab: { alignItems: 'center', paddingVertical: 4 },
  tabText: { color: white(0.65), fontSize: 16, fontWeight: '600', textShadowColor: black(0.6), textShadowRadius: 4 },
  tabActive: { color: colors.white, fontWeight: '700' },
  underline: { marginTop: 3, width: 24, height: 3, borderRadius: 2, backgroundColor: colors.accent },
});
