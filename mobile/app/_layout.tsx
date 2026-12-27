import { Stack } from 'expo-router';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { Platform, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AuthProvider } from '../src/auth/AuthProvider';
import { CartProvider } from '../src/cart/CartProvider';
import { CommentsSheet } from '../src/components/CommentsSheet';
import { DeleteAccountProvider } from '../src/components/DeleteAccount';
import { SaveActionProvider } from '../src/components/FolderSheet';
import { OfflineOverlay } from '../src/components/OfflineOverlay';
import { ShareSheet } from '../src/components/ShareSheet';
import { ToastProvider } from '../src/components/Toast';
import { CatalogDataProvider, useCatalog } from '../src/data/CatalogDataProvider';
import { MuteProvider } from '../src/feed/MuteProvider';
import { PlaybackProvider } from '../src/feed/PlaybackProvider';
import { ProfileProvider } from '../src/feed/ProfileProvider';
import { NetworkProvider } from '../src/net/NetworkProvider';
import { SavedProvider } from '../src/saved/SavedProvider';
import { SettingsProvider, useSettings } from '../src/settings/SettingsProvider';
import { ChatProvider } from '../src/social/ChatProvider';
import { CommentsProvider } from '../src/social/CommentsProvider';
import { IdentityProvider } from '../src/social/IdentityProvider';
import { LikesProvider } from '../src/social/LikesProvider';
import { ReportsProvider } from '../src/social/ReportsProvider';
import { ShareSheetProvider } from '../src/social/ShareSheetProvider';
import { colors } from '../src/theme';

export { RootErrorBoundary as ErrorBoundary } from '../src/components/ScreenError';

// The splash screen stays up until settings are loaded and the catalog has answered (or SPLASH_CAP_MS).
SplashScreen.preventAutoHideAsync().catch(() => {});
const SPLASH_CAP_MS = 5000;

/**
 * The saved-games viewer is a normal stack screen (not a modal sheet, which would cover the toast and the offline
 * screen): it slides up from below and closes with a downward swipe.
 */
export const VIEWER_SCREEN_OPTIONS = {
  animation: 'slide_from_bottom', gestureDirection: 'vertical', fullScreenGestureEnabled: true,
} as const;

/** Reports once the catalog has answered, with data or with an error. */
function CatalogAnswered({ onAnswered }: { onAnswered(): void }) {
  const { status } = useCatalog();
  useEffect(() => { if (status !== 'loading') onAnswered(); }, [status, onAnswered]);
  return null;
}

function RegionalApp({ onAnswered }: { onAnswered(): void }) {
  // Settings are loaded here: SettingsProvider renders nothing before that.
  const { settings } = useSettings();
  return (
    <CatalogDataProvider region={settings.region}>
      <CatalogAnswered onAnswered={onAnswered} />
      <ProfileProvider>
        <CartProvider>
          <SavedProvider>
            <MuteProvider>
              <PlaybackProvider>
                <ToastProvider>
                  <SaveActionProvider>
                    <IdentityProvider>
                      <ReportsProvider>
                        <LikesProvider>
                          <CommentsProvider>
                            <ChatProvider>
                              <ShareSheetProvider>
                                <DeleteAccountProvider>
                                  <StatusBar style="light" />
                                  <View style={{ flex: 1 }}>
                                    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.black } }}>
                                      <Stack.Screen name="saved/[folder]/[appid]" options={VIEWER_SCREEN_OPTIONS} />
                                    </Stack>
                                    <OfflineOverlay />
                                    <CommentsSheet />
                                    <ShareSheet />
                                  </View>
                                </DeleteAccountProvider>
                              </ShareSheetProvider>
                            </ChatProvider>
                          </CommentsProvider>
                        </LikesProvider>
                      </ReportsProvider>
                    </IdentityProvider>
                  </SaveActionProvider>
                </ToastProvider>
              </PlaybackProvider>
            </MuteProvider>
          </SavedProvider>
        </CartProvider>
      </ProfileProvider>
    </CatalogDataProvider>
  );
}

export default function RootLayout() {
  const hidden = useRef(false);
  const hideSplash = useRef(() => {
    if (hidden.current) return;
    hidden.current = true;
    SplashScreen.hideAsync().catch(() => {});
  }).current;
  // The app starts in portrait; a playing trailer unlocks rotation by itself (useRotateToFullscreen).
  useEffect(() => {
    if (Platform.OS === 'web') return;
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);
  useEffect(() => {
    const timer = setTimeout(hideSplash, SPLASH_CAP_MS);
    return () => clearTimeout(timer);
  }, [hideSplash]);
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <NetworkProvider>
        <AuthProvider>
          <SettingsProvider>
            <RegionalApp onAnswered={hideSplash} />
          </SettingsProvider>
        </AuthProvider>
      </NetworkProvider>
    </GestureHandlerRootView>
  );
}
