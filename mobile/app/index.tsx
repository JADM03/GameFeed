import { useIsFocused } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Platform as RNPlatform, StyleSheet, View } from 'react-native';
import { ErrorState } from '../src/components/ErrorState';
import { FeedView } from '../src/components/FeedView';
import { TopBar, type Tab } from '../src/components/TopBar';
import type { CatalogData } from '../src/data/catalogClient';
import { useCatalog } from '../src/data/CatalogDataProvider';
import type { Platform } from '../src/feed/eligibility';
import { emptyMessage } from '../src/feed/emptyMessage';
import type { FeedFilter } from '../src/feed/filters';
import { useCopy } from '../src/settings/SettingsProvider';

export { ErrorBoundary } from '../src/components/ScreenError';

export default function Index() {
  const catalog = useCatalog();
  if (catalog.status === 'loading') {
    return <View style={styles.center}><ActivityIndicator color="#fff" size="large" /></View>;
  }
  if (catalog.status === 'error') return <ErrorState onRetry={catalog.retry} />;
  return <Home data={catalog.data} />;
}

const filter: FeedFilter = { kind: 'all' };

function Home({ data }: { data: CatalogData }) {
  const copy = useCopy();
  const platform: Platform = RNPlatform.OS === 'web' ? 'web' : 'native';
  const screenFocused = useIsFocused();
  const [tab, setTab] = useState<Tab>('forYou');
  // Discover is mounted the first time its tab is shown (so it does not load trailers at startup) and kept after that.
  const [discoverShown, setDiscoverShown] = useState(false);
  if (tab === 'discover' && !discoverShown) setDiscoverShown(true);

  // Both feeds stay mounted so each keeps its position; the hidden one is paused and does not take touches.
  return (
    <View style={styles.container}>
      <View style={[StyleSheet.absoluteFill, tab !== 'forYou' && styles.hidden]} pointerEvents={tab === 'forYou' ? 'auto' : 'none'} accessibilityElementsHidden={tab !== 'forYou'} importantForAccessibility={tab === 'forYou' ? 'auto' : 'no-hide-descendants'}>
        <FeedView data={data} filter={filter} focused={screenFocused && tab === 'forYou'} emptyMessage={emptyMessage(copy, data, filter, platform)} />
      </View>
      <View style={[StyleSheet.absoluteFill, tab !== 'discover' && styles.hidden]} pointerEvents={tab === 'discover' ? 'auto' : 'none'} accessibilityElementsHidden={tab !== 'discover'} importantForAccessibility={tab === 'discover' ? 'auto' : 'no-hide-descendants'}>
        {discoverShown && <FeedView source="discover" data={data} filter={filter} focused={screenFocused && tab === 'discover'} emptyMessage={copy.nothingToDiscover} />}
      </View>
      <TopBar tab={tab} onTab={setTab} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  hidden: { opacity: 0 },
});
