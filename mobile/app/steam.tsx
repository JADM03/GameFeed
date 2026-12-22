import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useCart } from '../src/cart/CartProvider';
import { useCopy } from '../src/settings/SettingsProvider';
import { currentUrl, nextStep, parseAppids, progressLabel, startHandoff } from '../src/store/handoff';
import { decideNavigation, steamGuided } from '../src/store/storeCartProvider';

export { ErrorBoundary } from '../src/components/ScreenError';

/** Only Steam pages load as the main page; other web pages go to the system browser (see decideNavigation). */
function guardNavigation(req: { url: string; isTopFrame?: boolean }): boolean {
  const d = decideNavigation(req, steamGuided);
  if (d.openExternally) Linking.openURL(req.url).catch(() => {});
  return d.allow;
}

/** A real new tab with no link back to this page (no window.opener, no referrer). */
function openInNewTab(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer');
}

export default function SteamScreen() {
  const { appids } = useLocalSearchParams<{ appids?: string | string[] }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const cart = useCart();
  const ids = useMemo(() => parseAppids(appids), [appids]);
  const [state, setState] = useState(() => startHandoff(ids));
  const isWeb = Platform.OS === 'web';
  const url = currentUrl(state, steamGuided);
  const isLastGame = state.phase === 'game' && state.index === state.appids.length - 1;
  const gameName = state.phase === 'game' ? cart.items.find((i) => i.appid === state.appids[state.index])?.name : undefined;
  const progress = state.appids.length === 0 ? 1 : (state.phase === 'cart' ? state.appids.length : state.index + 1) / state.appids.length;

  const close = () => (router.canGoBack() ? router.back() : router.replace('/cart'));
  const next = () => {
    if (state.phase !== 'game') return;
    cart.markCarried(state.appids[state.index]);
    const s = nextStep(state);
    setState(s);
    // On the web the press is a user gesture, so the next page can open in its own tab right away.
    if (isWeb) openInNewTab(currentUrl(s, steamGuided));
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable style={styles.iconButton} onPress={close} accessibilityRole="button" accessibilityLabel={copy.close} hitSlop={8}>
          <Ionicons name="close" size={22} color="#fff" />
        </Pressable>
        <View style={styles.barBody}>
          <Text style={styles.progressText}>{progressLabel(state, copy)}</Text>
          {gameName !== undefined && <Text style={styles.gameName} numberOfLines={1}>{gameName}</Text>}
        </View>
        {state.phase === 'game' && (
          <Pressable
            style={styles.nextButton}
            onPress={next}
            accessibilityRole="button"
            accessibilityLabel={isLastGame ? copy.goToSteamCart : copy.next}
          >
            <Text style={styles.nextText}>{isLastGame ? copy.goToSteamCart : `${copy.next} →`}</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.track}><View style={[styles.fill, { width: `${progress * 100}%` }]} /></View>

      {isWeb ? (
        <View style={styles.web}>
          <Text style={styles.hint}>{copy.steamHint}</Text>
          <Pressable style={styles.openButton} onPress={() => openInNewTab(url)} accessibilityRole="button" accessibilityLabel={copy.openOnSteam}>
            <Ionicons name="open-outline" size={20} color="#000" />
            <Text style={styles.openText}>{copy.openOnSteam}</Text>
          </Pressable>
        </View>
      ) : (
        <WebView
          style={styles.webview}
          source={{ uri: url }}
          // The WebView opens any URL outside originWhitelist with Linking before calling the guard,
          // so a narrower list (or the default http/https one) would let other schemes and frames skip it.
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={guardNavigation}
          setSupportMultipleWindows={false}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8 },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  barBody: { flex: 1 },
  progressText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  gameName: { color: 'rgba(255,255,255,0.7)', fontSize: 13 },
  nextButton: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: '#a4d007' },
  nextText: { color: '#000', fontSize: 15, fontWeight: '700' },
  track: { height: 3, backgroundColor: 'rgba(255,255,255,0.15)' },
  fill: { height: 3, backgroundColor: '#a4d007' },
  webview: { flex: 1, backgroundColor: '#1b2838' },
  web: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  hint: { color: 'rgba(255,255,255,0.8)', fontSize: 15, textAlign: 'center' },
  openButton: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, backgroundColor: '#a4d007' },
  openText: { color: '#000', fontSize: 16, fontWeight: '700' },
});
