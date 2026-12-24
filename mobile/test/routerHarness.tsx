import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { renderRouter } from 'expo-router/testing-library';
import type { CatalogGame, RegionPrices } from '@shared/catalog';
import CategoryScreen from '../app/category/[key]';
import Index from '../app/index';
import GenresScreen from '../app/genres';
import SearchScreen from '../app/search';
import SearchFeedScreen from '../app/search-feed';
import GameDetails from '../app/game/[appid]';
import FolderGrid from '../app/saved/[folder]/index';
import FolderViewer from '../app/saved/[folder]/[appid]';
import { CartProvider } from '../src/cart/CartProvider';
import { SaveActionProvider } from '../src/components/FolderSheet';
import { ToastProvider } from '../src/components/Toast';
import { CatalogDataProvider } from '../src/data/CatalogDataProvider';
import { MuteProvider } from '../src/feed/MuteProvider';
import { ProfileProvider } from '../src/feed/ProfileProvider';
import { SavedProvider, useSaved, type SavedApi } from '../src/saved/SavedProvider';
import { SettingsProvider } from '../src/settings/SettingsProvider';
import { catalog, prices } from './fixtures';
import { ChatContext } from '../src/social/ChatProvider';
import { CommentsContext } from '../src/social/CommentsProvider';
import { ShareSheetContext } from '../src/social/ShareSheetProvider';
import { LikesContext } from '../src/social/LikesProvider';
import { enSettings, fakeChat, fakeComments, fakeFetch, fakeLikes, fakeShare, memoryStore } from './helpers';
import type { KeyValueStore } from '../src/data/catalogClient';

/** The saved-games API of the app being rendered, for tests that seed or change saved games. */
export let savedApi!: SavedApi;
function SavedProbe() { savedApi = useSaved(); return null; }

const pricesUs: RegionPrices = { ...prices, region: 'us', currency: 'USD' };

/** Renders the real router (index, search, category, game, saved folder and viewer) inside the app providers, English and in memory. */
export function renderApp(initialUrl: string, { games = catalog, profileStore = memoryStore({ 'genres:v1': '1' }), failFetch = false }: { games?: CatalogGame[]; profileStore?: KeyValueStore; failFetch?: boolean } = {}) {
  const routes = { '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games }, '/prices/us.json': pricesUs };
  const fetchFn = failFetch ? fakeFetch({}) : fakeFetch(routes);
  const catalogStore = memoryStore();
  const settingsStore = memoryStore();
  const cartStore = memoryStore();
  const savedStore = memoryStore();
  function Layout() {
    return (
      <SettingsProvider initial={enSettings} store={settingsStore}>
        <CatalogDataProvider region="us" deps={{ fetchFn, store: catalogStore }}>
          <ProfileProvider store={profileStore}>
            <CartProvider store={cartStore}>
              <SavedProvider store={savedStore}>
                <MuteProvider>
                  <ToastProvider>
                    <SaveActionProvider>
                     <LikesContext.Provider value={fakeLikes}>
                      <CommentsContext.Provider value={fakeComments}>
                      <ChatContext.Provider value={fakeChat}>
                      <ShareSheetContext.Provider value={fakeShare}>
                      <SavedProbe />
                      <GestureHandlerRootView style={{ flex: 1 }}>
                        <Stack screenOptions={{ headerShown: false }} />
                      </GestureHandlerRootView>
                      </ShareSheetContext.Provider>
                      </ChatContext.Provider>
                      </CommentsContext.Provider>
                     </LikesContext.Provider>
                    </SaveActionProvider>
                  </ToastProvider>
                </MuteProvider>
              </SavedProvider>
            </CartProvider>
          </ProfileProvider>
        </CatalogDataProvider>
      </SettingsProvider>
    );
  }
  return renderRouter(
    { _layout: Layout, index: Index, genres: GenresScreen, search: SearchScreen, 'category/[key]': CategoryScreen, 'search-feed': SearchFeedScreen, 'game/[appid]': GameDetails, 'saved/[folder]/index': FolderGrid, 'saved/[folder]/[appid]': FolderViewer },
    { initialUrl },
  );
}
