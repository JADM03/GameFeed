import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '../../src/components/EmptyState';
import { ErrorState } from '../../src/components/ErrorState';
import { FeedView } from '../../src/components/FeedView';
import { ScreenHeader } from '../../src/components/ScreenHeader';
import { useCatalog } from '../../src/data/CatalogDataProvider';
import { emptyMessage } from '../../src/feed/emptyMessage';
import { parseFilterKey } from '../../src/feed/filters';
import { currentPlatform } from '../../src/feed/platform';
import { useProfile } from '../../src/feed/ProfileProvider';
import { useGoBack } from '../../src/navigation/useGoBack';
import { useCopy } from '../../src/settings/SettingsProvider';
import { colors } from '../../src/theme';

export { ErrorBoundary } from '../../src/components/ScreenError';

export default function CategoryScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const catalog = useCatalog();
  const focused = useIsFocused();
  const { record } = useProfile();
  const filter = parseFilterKey(key ?? '');
  const genre = filter?.kind === 'genre' ? filter.genre : null;

  // Opening a genre counts as light interest in it, once per visit.
  const recorded = useRef(false);
  useEffect(() => {
    if (genre === null || recorded.current) return;
    recorded.current = true;
    record('filter', [genre]);
  }, [genre, record]);

  const goBack = useGoBack();
  let title = '';
  if (filter?.kind === 'genre') title = copy.genre(filter.genre);
  else if (filter) title = copy.chips[filter.kind];
  const header = <ScreenHeader title={title} onBack={goBack} floatingTop={insets.top} />;

  if (catalog.status === 'loading') {
    return <View style={styles.center}><ActivityIndicator color={colors.white} size="large" />{header}</View>;
  }
  if (catalog.status === 'error') return <View style={styles.screen}><ErrorState onRetry={catalog.retry} />{header}</View>;

  const platform = currentPlatform();
  return (
    <View style={styles.screen}>
      {filter === null
        ? <EmptyState message={copy.noMatches} />
        : (
          <FeedView
            data={catalog.data}
            filter={filter}
            focused={focused}
            emptyMessage={emptyMessage(copy, catalog.data, filter, platform)}
          />
        )}
      {header}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.black },
});
