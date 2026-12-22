import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Platform as RNPlatform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '../src/components/EmptyState';
import { ErrorState } from '../src/components/ErrorState';
import { FeedView } from '../src/components/FeedView';
import type { CatalogData } from '../src/data/catalogClient';
import { useCatalog } from '../src/data/CatalogDataProvider';
import type { Platform } from '../src/feed/eligibility';
import { useProfile } from '../src/feed/ProfileProvider';
import { useSearchFeed, type SearchFeedParams } from '../src/search/useSearchFeed';
import { useCopy } from '../src/settings/SettingsProvider';

export { ErrorBoundary } from '../src/components/ScreenError';

/** The route params, or null when they do not describe a search. */
function parseParams(mode: string | undefined, appid: string | undefined, q: string | undefined): SearchFeedParams | null {
  if (mode === 'game') {
    const id = Number(appid);
    return Number.isInteger(id) && id > 0 ? { mode: 'game', appid: id } : null;
  }
  if (mode === 'query') {
    const term = (q ?? '').trim();
    return term === '' ? null : { mode: 'query', q: term };
  }
  return null;
}

function SearchFeedBody({ params, data, header }: { params: SearchFeedParams; data: CatalogData; header: (title: string) => React.ReactNode }) {
  const copy = useCopy();
  const focused = useIsFocused();
  const { profile } = useProfile();
  const platform: Platform = RNPlatform.OS === 'web' ? 'web' : 'native';
  const { leading, origins, ready } = useSearchFeed(params, data, profile, platform);
  const title = params.mode === 'query' ? params.q : leading.find((e) => e.appid === params.appid)?.name ?? (origins.length > 0 ? copy.similarGames : '');

  if (!ready) return <View style={styles.center}><ActivityIndicator color="#fff" size="large" />{header(title)}</View>;
  return (
    <View style={styles.screen}>
      <FeedView
        key={params.mode === 'game' ? `game:${params.appid}` : `query:${params.q}`}
        data={data}
        filter={{ kind: 'all' }}
        source="search"
        search={{ leading, origins }}
        focused={focused}
        emptyMessage={params.mode === 'query' ? copy.noResults(params.q) : copy.noMatches}
      />
      {header(title)}
    </View>
  );
}

export default function SearchFeedScreen() {
  const { mode, appid, q } = useLocalSearchParams<{ mode?: string; appid?: string; q?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const catalog = useCatalog();
  const params = parseParams(mode, appid, q);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const header = (title: string) => (
    <View style={[styles.header, { top: insets.top }]}>
      <Pressable style={styles.back} onPress={goBack} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
        <Text style={styles.arrow}>←</Text>
      </Pressable>
      <Text style={styles.title} numberOfLines={1}>{title}</Text>
    </View>
  );

  if (catalog.status === 'loading') return <View style={styles.center}><ActivityIndicator color="#fff" size="large" />{header('')}</View>;
  if (catalog.status === 'error') return <View style={styles.screen}><ErrorState onRetry={catalog.retry} />{header('')}</View>;
  if (params === null) return <View style={styles.screen}><EmptyState message={copy.noMatches} />{header('')}</View>;
  return <SearchFeedBody params={params} data={catalog.data} header={header} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  header: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  arrow: { color: '#fff', fontSize: 22, fontWeight: '700' },
  title: { flex: 1, color: '#fff', fontSize: 20, fontWeight: '700' },
});
