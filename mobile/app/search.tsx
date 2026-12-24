import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform as RNPlatform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ErrorState } from '../src/components/ErrorState';
import { PriceLine } from '../src/components/GameOverlay';
import { useCatalog } from '../src/data/CatalogDataProvider';
import type { Platform } from '../src/feed/eligibility';
import { buildCategories, filterKey, type FeedFilter } from '../src/feed/filters';
import { search } from '../src/feed/search';
import { formatMoney } from '../src/format';
import { useStoreSearch } from '../src/search/useStoreSearch';
import { useCopy, useSettings } from '../src/settings/SettingsProvider';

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
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const data = catalog.status === 'ready' ? catalog.data : null;
  const result = useMemo(() => {
    if (!data) return { categories: [], games: [] };
    const platform: Platform = RNPlatform.OS === 'web' ? 'web' : 'native';
    // A genre is found by the name on screen and by its English one.
    const label = (f: FeedFilter) => (f.kind === 'genre' ? `${copy.genre(f.genre)} ${f.genre}` : copy.chips[f.kind]);
    return search(query, { games: data.catalog.games, prices: data.prices, platform, categories: buildCategories(data.catalog.games), label });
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
  if (catalog.status === 'loading') body = <ActivityIndicator color="#fff" size="large" style={styles.spinner} />;
  else if (catalog.status === 'error') body = <ErrorState onRetry={catalog.retry} />;
  else {
    body = (
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 16 }]}>
        {blank && <Text style={styles.section}>{copy.categoriesTitle}</Text>}
        {empty && <Text style={styles.empty}>{copy.noResults(query.trim())}</Text>}
        {result.categories.map((f) => {
          const label = f.kind === 'genre' ? copy.genre(f.genre) : copy.chips[f.kind];
          return (
            <Pressable key={filterKey(f)} style={styles.row} onPress={() => router.push(categoryHref(f))} accessibilityRole="button" accessibilityLabel={label}>
              <Text style={styles.rowText}>{label}</Text>
            </Pressable>
          );
        })}
        {data && result.games.map((g) => (
          <Pressable key={g.appid} style={styles.game} onPress={() => openGame(g.appid)} accessibilityRole="button" accessibilityLabel={g.name}>
            <Image source={{ uri: g.trailer.thumbnail || g.headerImage }} style={styles.thumb} contentFit="cover" />
            <View style={styles.gameInfo}>
              <Text style={styles.gameName} numberOfLines={2}>{g.name}</Text>
              <PriceLine game={g} price={data.prices.prices[String(g.appid)]} currency={data.prices.currency} />
            </View>
          </Pressable>
        ))}
        {store.hits.length > 0 && <Text style={styles.section}>{copy.onSteam}</Text>}
        {store.hits.map((h) => (
          <Pressable key={h.appid} style={styles.game} onPress={() => openGame(h.appid)} accessibilityRole="button" accessibilityLabel={h.name}>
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
        <Pressable style={styles.back} onPress={goBack} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
          <Text style={styles.arrow}>←</Text>
        </Pressable>
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={setQuery}
          placeholder={copy.searchPlaceholder}
          placeholderTextColor="rgba(255,255,255,0.5)"
          autoFocus
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={submit}
          selectionColor="#a4d007"
        />
      </View>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  arrow: { color: '#fff', fontSize: 22, fontWeight: '700' },
  input: { flex: 1, height: 40, paddingHorizontal: 14, borderRadius: 20, color: '#fff', fontSize: 16, backgroundColor: 'rgba(255,255,255,0.1)' },
  spinner: { marginTop: 32 },
  list: { paddingHorizontal: 12, paddingTop: 8, gap: 10 },
  section: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '600', textTransform: 'uppercase' },
  empty: { color: '#fff', fontSize: 16, textAlign: 'center', marginTop: 24 },
  row: { padding: 16, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)' },
  rowText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  game: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)' },
  thumb: { width: 96, height: 54, borderRadius: 6, backgroundColor: '#222' },
  gameInfo: { flex: 1, gap: 4 },
  hitPrice: { color: '#fff', fontSize: 14, fontWeight: '700' },
  gameName: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
