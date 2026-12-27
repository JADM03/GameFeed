import type { CatalogGame } from '@shared/catalog';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PriceLine } from '../../../src/components/GameOverlay';
import { HeaderButton } from '../../../src/components/HeaderButton';
import { ScreenHeader } from '../../../src/components/ScreenHeader';
import { useCatalog } from '../../../src/data/CatalogDataProvider';
import { useGoBack } from '../../../src/navigation/useGoBack';
import { INTERESTED } from '../../../src/saved/saved';
import { useSaved } from '../../../src/saved/SavedProvider';
import { useFolderGames } from '../../../src/saved/useFolderGames';
import { useFolderMenu } from '../../../src/saved/useFolderMenu';
import { useGameMenu } from '../../../src/saved/useGameMenu';
import { useCopy } from '../../../src/settings/SettingsProvider';
import { colors, white } from '../../../src/theme';

export { ErrorBoundary } from '../../../src/components/ScreenError';

export default function SavedFolder() {
  const { folder = 'all' } = useLocalSearchParams<{ folder: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const saved = useSaved();
  const catalog = useCatalog();
  const goBack = useGoBack();

  const data = catalog.status === 'ready' ? catalog.data : null;
  const gamesById = new Map<number, CatalogGame>((data?.catalog.games ?? []).map((g) => [g.appid, g]));
  const meta = folder === 'all' ? null : saved.state.folders[folder];
  const system = folder === INTERESTED || !!meta?.system;
  const title = folder === 'all' ? copy.allSaved : system ? copy.interestedFolder : meta && !meta.deleted ? meta.name : '';
  const items = useFolderGames(folder);
  const { openGameMenu, menuElement } = useGameMenu(folder);
  const { open: openFolderMenu, element: folderMenuElement } = useFolderMenu();
  // The folder was deleted (here, or by a sync from another device): leave instead of showing an empty, nameless screen.
  const gone = meta?.deleted === true && !system;
  useEffect(() => {
    if (gone) goBack();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ScreenHeader title={title} onBack={goBack}>
        {folder !== 'all' && <HeaderButton icon="ellipsis-horizontal" label={copy.folderMenu} onPress={() => openFolderMenu(folder)} />}
      </ScreenHeader>

      {items.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{folder === 'all' ? copy.savedEmptyHint : copy.folderEmpty}</Text>
        </View>
      ) : (
        <FlatList
          data={items}
          numColumns={2}
          keyExtractor={(g) => String(g.appid)}
          contentContainerStyle={[styles.grid, { paddingBottom: insets.bottom + 16 }]}
          columnWrapperStyle={styles.columns}
          renderItem={({ item }) => {
            const game = gamesById.get(item.appid);
            const price = game && data ? data.prices.prices[String(item.appid)] : undefined;
            return (
              <Pressable
                style={styles.tile}
                onPress={() => router.push(`/saved/${folder}/${item.appid}`)}
                onLongPress={() => openGameMenu(item)}
                accessibilityRole="button"
              >
                <Image source={{ uri: game?.headerImage ?? item.headerImage }} style={styles.cover} contentFit="cover" />
                <Text style={styles.name} numberOfLines={2}>{game?.name ?? item.name}</Text>
                {game && data && <PriceLine game={game} price={price} currency={data.prices.currency} />}
              </Pressable>
            );
          }}
        />
      )}
      {menuElement}
      {folderMenuElement}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyTitle: { color: white(0.8), fontSize: 16, textAlign: 'center' },
  grid: { paddingHorizontal: 12, gap: 12 },
  columns: { gap: 12 },
  tile: { flex: 1, maxWidth: '50%', gap: 4 },
  cover: { width: '100%', aspectRatio: 460 / 215, borderRadius: 8, backgroundColor: colors.placeholder },
  name: { color: colors.white, fontSize: 14, fontWeight: '600' },
});
