import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { ActivityIndicator, Platform as RNPlatform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '../../src/components/EmptyState';
import { ErrorState } from '../../src/components/ErrorState';
import { FeedView } from '../../src/components/FeedView';
import { useCatalog } from '../../src/data/CatalogDataProvider';
import type { Platform } from '../../src/feed/eligibility';
import { emptyMessage } from '../../src/feed/emptyMessage';
import { parseFilterKey } from '../../src/feed/filters';
import { useProfile } from '../../src/feed/ProfileProvider';
import { useCopy } from '../../src/settings/SettingsProvider';

export { ErrorBoundary } from '../../src/components/ScreenError';

export default function CategoryScreen() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const router = useRouter();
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

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const title = filter === null ? '' : filter.kind === 'genre' ? copy.genre(filter.genre) : filter.kind === 'all' ? copy.chips.all : copy.chips[filter.kind];
  const header = (
    <View style={[styles.header, { top: insets.top }]}>
      <Pressable style={styles.back} onPress={goBack} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
        <Text style={styles.arrow}>←</Text>
      </Pressable>
      <Text style={styles.title} numberOfLines={1}>{title}</Text>
    </View>
  );

  if (catalog.status === 'loading') {
    return <View style={styles.center}><ActivityIndicator color="#fff" size="large" />{header}</View>;
  }
  if (catalog.status === 'error') return <View style={styles.screen}><ErrorState onRetry={catalog.retry} />{header}</View>;

  const platform: Platform = RNPlatform.OS === 'web' ? 'web' : 'native';
  return (
    <View style={styles.screen}>
      {filter === null
        ? <EmptyState message={copy.noMatches} />
        : <FeedView data={catalog.data} filter={filter} focused={focused} emptyMessage={emptyMessage(copy, catalog.data, filter, platform)} />}
      {header}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  header: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  arrow: { color: '#fff', fontSize: 22, fontWeight: '700' },
  title: { flex: 1, color: '#fff', fontSize: 20, fontWeight: '700' },
});
