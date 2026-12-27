import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { accountGate } from '../auth/account';
import { useReadySession } from '../auth/AuthProvider';
import { useOverlayOpen } from '../feed/overlays';
import { useSaved } from '../saved/SavedProvider';
import { useCopy, useSettings } from '../settings/SettingsProvider';
import { chatIdFor, isSteamImage } from '../social/chat';
import { useChat } from '../social/chatContext';
import { shareGame } from '../social/share';
import { useShareSheet, type ShareTarget } from '../social/ShareSheetProvider';
import { useMask } from '../social/useMask';
import { black, colors, white } from '../theme';
import { Avatar } from './Avatar';
import { shouldCloseSheet } from './CommentsSheet';
import { useToast } from './Toast';

const RECENT = 5;
const SLIDE_MS = 250;

/**
 * Bottom sheet to send the targeted game to a recent conversation, to search for someone, or to use the system share sheet.
 * A plain overlay, not a native modal window, so toasts show above it.
 */
export function ShareSheet() {
  const copy = useCopy();
  const mask = useMask();
  const { settings } = useSettings();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const router = useRouter();
  const toast = useToast();
  const chat = useChat();
  const session = useReadySession();
  const { state: saved } = useSaved();
  const { target, close } = useShareSheet();
  const [sending, setSending] = useState<string | null>(null);

  const isOpen = target !== null;
  useOverlayOpen(isOpen);
  // Kept while it slides down after closing.
  const [shown, setShown] = useState<ShareTarget | null>(target);
  const [mounted, setMounted] = useState(isOpen);
  const enter = useRef(new Animated.Value(1)).current;
  const slide = useRef(new Animated.Value(0)).current;
  const me = session?.uid ?? '';

  useEffect(() => {
    if (target) {
      setShown(target);
      setMounted(true);
      setSending(null);
      slide.setValue(0);
      Animated.timing(enter, { toValue: 0, duration: SLIDE_MS, useNativeDriver: true }).start();
    } else {
      Animated.timing(enter, {
        toValue: 1, duration: SLIDE_MS, useNativeDriver: true,
      }).start(({ finished }) => { if (finished) setMounted(false); });
    }
  }, [target, enter, slide]);

  const dismissRef = useRef(close);
  dismissRef.current = close;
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

  useEffect(() => {
    if (!isOpen) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { dismissRef.current(); return true; });
    return () => sub.remove();
  }, [isOpen]);

  if (!mounted || !shown) return null;
  const game = shown;
  // The server only takes images from Steam: the game's own, else the one kept in Saved.
  const savedImage = saved.games[String(game.appid)]?.headerImage;
  const image = [game.headerImage, savedImage].find((url) => isSteamImage(url)) ?? null;
  const canSend = chat.canChat && me !== '' && image !== null;
  const recent = canSend ? chat.inbox.filter((c) => !chat.gone(c.other)).slice(0, RECENT) : [];

  const send = async (other: string) => {
    if (sending !== null || image === null) return;
    const name = mask(chat.nameOf(other) ?? '…');
    setSending(other);
    const ok = await chat.sendGame(chatIdFor(me, other), { appid: game.appid, name: game.name, image }, game.genres).catch(() => false);
    setSending(null);
    if (ok) { close(); toast.show(copy.chatSentTo(name)); } else toast.show(copy.chatSendFailed);
  };
  const search = () => { close(); router.push(`/chats/new?game=${game.appid}`); };
  const more = () => { close(); void shareGame(game, settings.language); };

  const translateY = Animated.add(enter.interpolate({ inputRange: [0, 1], outputRange: [0, height] }), slide);
  const dim = enter.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  return (
    <View
      style={[styles.overlay, { pointerEvents: isOpen ? 'box-none' : 'none' }]}
      testID="share-overlay"
      accessibilityViewIsModal={isOpen}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: dim }]}>
        <Pressable style={styles.fill} onPress={close} accessibilityRole="button" accessibilityLabel={copy.close} />
      </Animated.View>
      <View style={[styles.fill, styles.passThrough]} />
      <Animated.View style={[styles.sheet, { paddingBottom: insets.bottom + 8, transform: [{ translateY }] }]}>
        <View style={styles.handleZone} {...pan.panHandlers} testID="share-handle">
          <View style={styles.handle} />
        </View>
        <View style={styles.header}>
          <Text style={styles.title} numberOfLines={1}>{game.name}</Text>
          <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={copy.close} hitSlop={8}>
            <Ionicons name="close" size={24} color={colors.white} />
          </Pressable>
        </View>
        {canSend && (
          <>
            <Text style={styles.section}>{copy.shareSendTo}</Text>
            {recent.map((c) => {
              const name = mask(chat.nameOf(c.other) ?? '');
              return (
                <Pressable
                  key={c.id}
                  style={[styles.row, sending === c.other && styles.rowBusy]}
                  onPress={() => { void send(c.other); }}
                  disabled={sending !== null}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: sending !== null }}
                >
                  <Avatar name={name || '?'} size={36} />
                  <Text style={styles.rowText} numberOfLines={1}>{name ? `@${name}` : '…'}</Text>
                </Pressable>
              );
            })}
            <Pressable style={styles.row} onPress={search} accessibilityRole="button">
              <Ionicons name="search" size={22} color={colors.white} />
              <Text style={styles.rowText}>{copy.shareSearch}</Text>
            </Pressable>
          </>
        )}
        {!chat.canChat && (
          <Text style={styles.note}>
            {accountGate(session) === 'verify' ? copy.shareNeedsVerify : copy.shareNeedsAccount}
          </Text>
        )}
        <Pressable style={styles.row} onPress={more} accessibilityRole="button">
          <Ionicons name="share-outline" size={22} color={colors.white} />
          <Text style={styles.rowText}>{copy.shareMore}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Same layer as the comments sheet: above the screens, below the offline screen and the toast.
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 500, elevation: 500 },
  fill: { flex: 1 },
  backdrop: { backgroundColor: black(0.5) },
  passThrough: { pointerEvents: 'none' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 16, paddingTop: 12 },
  handleZone: { alignItems: 'center', paddingVertical: 6, marginTop: -6 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: white(0.35) },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingBottom: 8 },
  title: { color: colors.white, fontSize: 17, fontWeight: '700', flex: 1 },
  section: { color: white(0.6), fontSize: 13, fontWeight: '600', paddingTop: 4, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowBusy: { opacity: 0.5 },
  rowText: { color: colors.white, fontSize: 16, flex: 1 },
  note: { color: white(0.6), fontSize: 13, paddingBottom: 4 },
});
