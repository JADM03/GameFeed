import { getLocales } from 'expo-localization';
import { usePathname, useRouter, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { stringsFor, type Strings } from '../i18n/strings';
import { useCopy } from '../settings/SettingsProvider';
import { colors, white } from '../theme';

function Notice({ copy, error, onRetry, onHome }: { copy: Strings; error: Error; onRetry(): void; onHome?(): void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <View style={styles.container}>
      <Text style={styles.title} accessibilityRole="header">{copy.crashTitle}</Text>
      <Pressable style={styles.button} onPress={onRetry} accessibilityRole="button">
        <Text style={styles.buttonText}>{copy.retry}</Text>
      </Pressable>
      {onHome && (
        <Pressable style={[styles.button, styles.secondary]} onPress={onHome} accessibilityRole="button">
          <Text style={[styles.buttonText, styles.secondaryText]}>{copy.goHome}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Takes the place of a page that failed to draw; the rest of the app keeps working. Every route exports it. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const copy = useCopy();
  const router = useRouter();
  const home = usePathname() === '/';
  return <Notice copy={copy} error={error} onRetry={() => { void retry(); }} onHome={home ? undefined : () => router.dismissTo('/')} />;
}

/** The whole app failed: no provider can be trusted here, so the language is the device's. */
export function RootErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  // The failure may have come before the app hid the splash screen.
  useEffect(() => { SplashScreen.hideAsync().catch(() => {}); }, []);
  const copy = stringsFor(getLocales()[0]?.languageCode === 'es' ? 'es' : 'en');
  return <Notice copy={copy} error={error} onRetry={() => { void retry(); }} />;
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: colors.black },
  title: { color: colors.white, fontSize: 18, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  button: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, backgroundColor: colors.white },
  buttonText: { color: colors.black, fontSize: 15, fontWeight: '600' },
  secondary: { backgroundColor: white(0.18) },
  secondaryText: { color: colors.white },
});
