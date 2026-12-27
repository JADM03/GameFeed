import { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackButton } from '../src/components/HeaderButton';
import { useGoBack } from '../src/navigation/useGoBack';
import { ErrorState } from '../src/components/ErrorState';
import { GenrePicker } from '../src/components/GenrePicker';
import { useToast } from '../src/components/Toast';
import { useCatalog } from '../src/data/CatalogDataProvider';
import { menuGenres } from '../src/feed/filters';
import { useProfile } from '../src/feed/ProfileProvider';
import { useCopy } from '../src/settings/SettingsProvider';
import { colors } from '../src/theme';

export { ErrorBoundary } from '../src/components/ScreenError';

/** Settings → Favourite genres. */
export default function GenresScreen() {
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const toast = useToast();
  const catalog = useCatalog();
  const { chooseGenres } = useProfile();
  const games = catalog.status === 'ready' ? catalog.data.catalog.games : null;
  const genres = useMemo(() => (games ? menuGenres(games) : []), [games]);
  const goBack = useGoBack();
  const save = (chosen: string[]) => {
    chooseGenres(chosen);
    toast.show(copy.genresSaved);
    goBack();
  };
  return (
    <View style={styles.screen}>
      {catalog.status === 'loading' ? <View style={styles.center}><ActivityIndicator color={colors.white} size="large" /></View>
        : catalog.status === 'error' ? <ErrorState onRetry={catalog.retry} />
          : <GenrePicker genres={genres} doneLabel={copy.genresSave} onDone={save} />}
      <BackButton onPress={goBack} style={[styles.back, { top: insets.top + 8 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  back: { position: 'absolute', left: 12 },
});
