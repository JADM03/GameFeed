import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ErrorState } from '../src/components/ErrorState';
import { GenrePicker } from '../src/components/GenrePicker';
import { useToast } from '../src/components/Toast';
import { useCatalog } from '../src/data/CatalogDataProvider';
import { menuGenres } from '../src/feed/filters';
import { useProfile } from '../src/feed/ProfileProvider';
import { useCopy } from '../src/settings/SettingsProvider';

export { ErrorBoundary } from '../src/components/ScreenError';

/** Settings → Favourite genres. */
export default function GenresScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const toast = useToast();
  const catalog = useCatalog();
  const { chooseGenres } = useProfile();
  const games = catalog.status === 'ready' ? catalog.data.catalog.games : null;
  const genres = useMemo(() => (games ? menuGenres(games) : []), [games]);
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const save = (chosen: string[]) => {
    chooseGenres(chosen);
    toast.show(copy.genresSaved);
    goBack();
  };
  return (
    <View style={styles.screen}>
      {catalog.status === 'loading' ? <View style={styles.center}><ActivityIndicator color="#fff" size="large" /></View>
        : catalog.status === 'error' ? <ErrorState onRetry={catalog.retry} />
          : <GenrePicker genres={genres} doneLabel={copy.genresSave} onDone={save} />}
      <Pressable style={[styles.back, { top: insets.top + 8 }]} onPress={goBack} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
        <Ionicons name="chevron-back" size={24} color="#fff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  back: { position: 'absolute', left: 12, padding: 6 },
});
