import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReadySession } from '../../src/auth/AuthProvider';
import { Avatar } from '../../src/components/Avatar';
import { useToast } from '../../src/components/Toast';
import { useCatalog } from '../../src/data/CatalogDataProvider';
import { useMask } from '../../src/social/useMask';
import { useSaved } from '../../src/saved/SavedProvider';
import { useCopy } from '../../src/settings/SettingsProvider';
import { chatIdFor, isSteamImage, type SharedGame } from '../../src/social/chat';
import { useChat } from '../../src/social/ChatProvider';

export { ErrorBoundary } from '../../src/components/ScreenError';

const SEARCH_DELAY_MS = 350;

type Found = { uid: string; username: string } | null;

export default function NewChat() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const toast = useToast();
  const mask = useMask();
  const chat = useChat();
  const catalog = useCatalog();
  const { state: saved } = useSaved();
  const session = useReadySession();
  const params = useLocalSearchParams<{ game?: string }>();
  const [text, setText] = useState('');
  // undefined: nothing searched for the current text yet.
  const [found, setFound] = useState<Found | undefined>(undefined);
  const searchId = useRef(0);
  const choosing = useRef(false);
  const me = session?.uid ?? '';
  const allowed = chat.canChat && me !== '';
  // Without an account a deep link explains why and leaves.
  useEffect(() => {
    if (allowed) return;
    chat.requireAccount();
    if (router.canGoBack()) router.back(); else router.replace('/');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed]);
  const name = text.trim().replace(/^@/, '');

  useEffect(() => {
    const id = ++searchId.current;
    setFound(undefined);
    if (name === '' || !allowed) return undefined;
    const timer = setTimeout(() => {
      chat.findUser(name).then((u) => { if (searchId.current === id) setFound(u); }, () => { if (searchId.current === id) setFound(null); });
    }, SEARCH_DELAY_MS);
    return () => { clearTimeout(timer); searchId.current += 1; };
    // `chat` changes identity with the inbox; the search only depends on what was typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  /** The game to send: from the catalog, else what was saved; null when there is none with an image from Steam. */
  const pending = (): { game: SharedGame; genres: string[] } | null | undefined => {
    if (params.game === undefined) return undefined;
    const appid = Number(params.game);
    const g = catalog.status === 'ready' ? catalog.data.catalog.games.find((x) => x.appid === appid) : undefined;
    if (g && isSteamImage(g.headerImage)) return { game: { appid, name: g.name, image: g.headerImage }, genres: g.genres };
    const s = saved.games[String(appid)];
    if (s && s.name !== '' && isSteamImage(s.headerImage)) return { game: { appid, name: s.name, image: s.headerImage }, genres: g?.genres ?? [] };
    return null;
  };

  const choose = async (user: { uid: string; username: string }) => {
    if (choosing.current || !allowed) return;
    choosing.current = true;
    try {
      const chatId = chatIdFor(me, user.uid);
      const toSend = pending();
      if (toSend === undefined) { router.push(`/chats/${chatId}`); return; }
      const ok = toSend !== null && await chat.sendGame(chatId, toSend.game, toSend.genres).catch(() => false);
      if (ok) {
        toast.show(copy.chatSentTo(mask(user.username)));
        router.back();
      } else {
        router.replace(`/chats/${chatId}`);
        toast.show(copy.chatSendFailed);
      }
    } finally {
      choosing.current = false;
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable style={styles.iconButton} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </Pressable>
        <Text style={styles.title}>{copy.chatNew}</Text>
      </View>
      <TextInput
        style={styles.input}
        value={text}
        onChangeText={setText}
        placeholder={copy.chatSearchPlaceholder}
        placeholderTextColor="rgba(255,255,255,0.5)"
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
      />
      {found && (
        <Pressable style={styles.row} onPress={() => { choose(found).catch(() => {}); }} accessibilityRole="button" accessibilityLabel={`@${mask(found.username)}`}>
          <Avatar name={mask(found.username)} size={44} />
          <Text style={styles.name}>{`@${mask(found.username)}`}</Text>
        </Pressable>
      )}
      {found === null && name !== '' && <Text style={styles.empty}>{copy.chatNoUser}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 56 },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  title: { flex: 1, color: '#fff', fontSize: 20, fontWeight: '700' },
  input: { marginHorizontal: 16, marginTop: 8, color: '#fff', fontSize: 16, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.12)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  name: { color: '#fff', fontSize: 16, fontWeight: '700' },
  empty: { color: 'rgba(255,255,255,0.7)', fontSize: 15, textAlign: 'center', paddingVertical: 32 },
});
