import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';
import { black, colors } from '../theme';

interface Props {
  count: number;
  onSaved(): void;
  onCart(): void;
  onSettings(): void;
  onChat(): void;
  /** Some conversation has a message you have not read. */
  chatUnread: boolean;
}

export function HeaderActions({ count, onSaved, onCart, onSettings, onChat, chatUnread }: Props) {
  const copy = useCopy();
  return (
    <View style={styles.row}>
      <Pressable
        style={styles.button}
        onPress={onChat}
        accessibilityRole="button"
        accessibilityLabel={chatUnread ? `${copy.chatTitle}, ${copy.chatUnreadLabel}` : copy.chatTitle}
        hitSlop={6}
      >
        <Ionicons name="chatbubbles-outline" size={22} color={colors.white} />
        {chatUnread && <View style={styles.dot} testID="chat-unread-dot" />}
      </Pressable>
      <Pressable style={styles.button} onPress={onSaved} accessibilityRole="button" accessibilityLabel={copy.savedTitle} hitSlop={6}>
        <Ionicons name="bookmark-outline" size={22} color={colors.white} />
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={onCart}
        accessibilityRole="button"
        accessibilityLabel={count > 0 ? `${copy.cart} (${count})` : copy.cart}
        hitSlop={6}
      >
        <Ionicons name="cart-outline" size={24} color={colors.white} />
        {count > 0 && <View style={styles.badge}><Text style={styles.badgeText}>{count > 99 ? '99+' : String(count)}</Text></View>}
      </Pressable>
      <Pressable style={styles.button} onPress={onSettings} accessibilityRole="button" accessibilityLabel={copy.settings} hitSlop={6}>
        <Ionicons name="settings-outline" size={22} color={colors.white} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 12 },
  button: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: black(0.45) },
  badge: {
    position: 'absolute', top: -2, right: -2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent,
  },
  dot: { position: 'absolute', top: 4, right: 4, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
  badgeText: { color: colors.black, fontSize: 11, fontWeight: '700' },
});
