import { useIsFocused } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { ErrorState } from '../src/components/ErrorState';
import { FeedView } from '../src/components/FeedView';
import { GenrePicker } from '../src/components/GenrePicker';
import { TopBar, type Tab } from '../src/components/TopBar';
import type { CatalogData } from '../src/data/catalogClient';
import { useCatalog } from '../src/data/CatalogDataProvider';
import { emptyMessage } from '../src/feed/emptyMessage';
import { menuGenres, type FeedFilter } from '../src/feed/filters';
import { currentPlatform } from '../src/feed/platform';
import { useProfile } from '../src/feed/ProfileProvider';
import { useCopy } from '../src/settings/SettingsProvider';
import { colors } from '../src/theme';

export { ErrorBoundary } from '../src/components/ScreenError';

export default function Index() {
  const catalog = useCatalog();
  const copy = useCopy();
  const { loaded, askGenres, chooseGenres } = useProfile();
  const games = catalog.status === 'ready' ? catalog.data.catalog.games : null;
  const genres = useMemo(() => (askGenres && games ? menuGenres(games) : []), [askGenres, games]);
  if (catalog.status === 'error') return <ErrorState onRetry={catalog.retry} />;
  // The feed waits for the profile, so someone new is asked before its first batch is made.
  if (catalog.status === 'loading' || !loaded) {
    return <View style={styles.center}><ActivityIndicator color={colors.white} size="large" /></View>;
  }
  if (genres.length > 0) {
    return (
      <GenrePicker
        genres={genres}
        doneLabel={copy.genresStart}
        onDone={chooseGenres}
        onSkip={() => chooseGenres([])}
      />
    );
  }
  return <Home data={catalog.data} />;
}

const filter: FeedFilter = { kind: 'all' };

function Home({ data }: { data: CatalogData }) {
  const copy = useCopy();
  const platform = currentPlatform();
  const screenFocused = useIsFocused();
  const [tab, setTab] = useState<Tab>('forYou');
  // Discover is mounted the first time its tab is shown (so it does not load trailers at startup) and kept after that.
  const [discoverShown, setDiscoverShown] = useState(false);
  if (tab === 'discover' && !discoverShown) setDiscoverShown(true);

  // Both feeds stay mounted so each keeps its position; the hidden one is paused and does not take touches.
  return (
    <View style={styles.container}>
      <View
        style={[StyleSheet.absoluteFill, tab !== 'forYou' && styles.hidden]}
        pointerEvents={tab === 'forYou' ? 'auto' : 'none'}
        accessibilityElementsHidden={tab !== 'forYou'}
        importantForAccessibility={tab === 'forYou' ? 'auto' : 'no-hide-descendants'}
      >
        <FeedView
          data={data}
          filter={filter}
          focused={screenFocused && tab === 'forYou'}
          emptyMessage={emptyMessage(copy, data, filter, platform)}
        />
      </View>
      <View
        style={[StyleSheet.absoluteFill, tab !== 'discover' && styles.hidden]}
        pointerEvents={tab === 'discover' ? 'auto' : 'none'}
        accessibilityElementsHidden={tab !== 'discover'}
        importantForAccessibility={tab === 'discover' ? 'auto' : 'no-hide-descendants'}
      >
        {discoverShown && (
          <FeedView
            source="discover"
            data={data}
            filter={filter}
            focused={screenFocused && tab === 'discover'}
            emptyMessage={copy.nothingToDiscover}
          />
        )}
      </View>
      <TopBar tab={tab} onTab={setTab} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.black },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.black },
  hidden: { opacity: 0 },
});
