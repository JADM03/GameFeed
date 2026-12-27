import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ErrorState } from '../src/components/ErrorState';
import { PriceLine } from '../src/components/GameOverlay';
import { BackButton } from '../src/components/HeaderButton';
import { useCatalog } from '../src/data/CatalogDataProvider';
import { buildCategories, filterKey, type FeedFilter } from '../src/feed/filters';
import { currentPlatform } from '../src/feed/platform';
import { search } from '../src/feed/search';
import { formatMoney } from '../src/format';
import { useGoBack } from '../src/navigation/useGoBack';
import { useStoreSearch } from '../src/search/useStoreSearch';
import { useCopy, useSettings } from '../src/settings/SettingsProvider';
import { colors, white } from '../src/theme';

export { ErrorBoundary } from '../src/components/ScreenError';

/** Route for a category; the genre name is escaped because it can hold spaces and symbols. */
function categoryHref(f: FeedFilter): string {
  return `/category/${f.kind === 'genre' ? `genre:${encodeURIComponent(f.genre)}` : filterKey(f)}`;
}

export default function SearchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const { settings } = useSettings();
  const catalog = useCatalog();
  const [query, setQuery] = useState('');
  const goBack = useGoBack();

  const data = catalog.status === 'ready' ? catalog.data : null;
  const result = useMemo(() => {
    if (!data) return { categories: [], games: [] };
    const platform = currentPlatform();
    // A genre is found by the name on screen and by its English one.
    const label = (f: FeedFilter) => (f.kind === 'genre' ? `${copy.genre(f.genre)} ${f.genre}` : copy.chips[f.kind]);
    return search(query, {
      games: data.catalog.games, prices: data.prices, platform, categories: buildCategories(data.catalog.games), label,
    });
  }, [data, query, copy]);

  const catalogIds = useMemo(() => new Set(data?.catalog.games.map((g) => g.appid) ?? []), [data]);
  const store = useStoreSearch(query, catalogIds, settings.region, settings.language);
  const openGame = (appid: number) => router.push(`/search-feed?mode=game&appid=${appid}`);
  const submit = () => {
    const q = query.trim();
    if (q !== '') router.push(`/search-feed?mode=query&q=${encodeURIComponent(q)}`);
  };

  const blank = query.trim() === '';
  const empty = !blank && result.categories.length === 0 && result.games.length === 0 && store.hits.length === 0 && !store.loading;

  let body;
  if (catalog.status === 'loading') body = <ActivityIndicator color={colors.white} size="large" style={styles.spinner} />;
  else if (catalog.status === 'error') body = <ErrorState onRetry={catalog.retry} />;
  else {
    body = (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 16 }]}>
        {blank && <Text style={styles.section}>{copy.categoriesTitle}</Text>}
        {empty && <Text style={styles.empty}>{copy.noResults(query.trim())}</Text>}
        {result.categories.map((f) => {
          const label = f.kind === 'genre' ? copy.genre(f.genre) : copy.chips[f.kind];
          return (
            <Pressable
              key={filterKey(f)}
              style={styles.row}
              onPress={() => router.push(categoryHref(f))}
              accessibilityRole="button"
              accessibilityLabel={label}
            >
              <Text style={styles.rowText}>{label}</Text>
            </Pressable>
          );
        })}
        {data && result.games.map((g) => (
          <Pressable
            key={g.appid}
            style={styles.game}
            onPress={() => openGame(g.appid)}
            accessibilityRole="button"
            accessibilityLabel={g.name}
          >
            <Image source={{ uri: g.trailer.thumbnail || g.headerImage }} style={styles.thumb} contentFit="cover" />
            <View style={styles.gameInfo}>
              <Text style={styles.gameName} numberOfLines={2}>{g.name}</Text>
              <PriceLine game={g} price={data.prices.prices[String(g.appid)]} currency={data.prices.currency} />
            </View>
          </Pressable>
        ))}
        {store.hits.length > 0 && <Text style={styles.section}>{copy.onSteam}</Text>}
        {store.hits.map((h) => (
          <Pressable
            key={h.appid}
            style={styles.game}
            onPress={() => openGame(h.appid)}
            accessibilityRole="button"
            accessibilityLabel={h.name}
          >
            <Image source={{ uri: h.image }} style={styles.thumb} contentFit="cover" />
            <View style={styles.gameInfo}>
              <Text style={styles.gameName} numberOfLines={2}>{h.name}</Text>
              {h.price ? <Text style={styles.hitPrice}>{formatMoney(h.price.final, h.currency ?? 'USD')}</Text>
                : h.free ? <Text style={styles.hitPrice}>{copy.free}</Text> : null}
            </View>
          </Pressable>
        ))}
      </ScrollView>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <BackButton onPress={goBack} />
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder={copy.searchPlaceholder}
          placeholderTextColor={white(0.5)}
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={submit}
          selectionColor={colors.accent}
        />
      </View>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  input: { flex: 1, height: 40, paddingHorizontal: 14, borderRadius: 20, color: colors.white, fontSize: 16, backgroundColor: white(0.1) },
  spinner: { marginTop: 32 },
  list: { paddingHorizontal: 12, paddingTop: 8, gap: 10 },
  section: { color: white(0.6), fontSize: 13, fontWeight: '600', textTransform: 'uppercase' },
  empty: { color: colors.white, fontSize: 16, textAlign: 'center', marginTop: 24 },
  row: { padding: 16, borderRadius: 12, backgroundColor: white(0.06) },
  rowText: { color: colors.white, fontSize: 16, fontWeight: '600' },
  game: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8, borderRadius: 12, backgroundColor: white(0.06) },
  thumb: { width: 96, height: 54, borderRadius: 6, backgroundColor: colors.thumbnail },
  gameInfo: { flex: 1, gap: 4 },
  hitPrice: { color: colors.white, fontSize: 14, fontWeight: '700' },
  gameName: { color: colors.white, fontSize: 15, fontWeight: '600' },
});
