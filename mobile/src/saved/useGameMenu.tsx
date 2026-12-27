import type { CatalogGame } from '@shared/catalog';
import type { ReactElement } from 'react';
import { useState } from 'react';
import { ActionMenu, type MenuSpec } from '../components/ActionMenu';
import { useFolderSheet } from '../components/FolderSheet';
import { useCatalog } from '../data/CatalogDataProvider';
import { useCopy } from '../settings/SettingsProvider';
import type { SavedGame } from './saved';
import { useSaved } from './SavedProvider';

/**
 * The long-press menu of a saved game inside a folder ('all' = every saved game).
 * Returns the function that opens it and the element to render (the dialog).
 */
export function useGameMenu(folder: string | 'all'): { openGameMenu(item: SavedGame): void; menuElement: ReactElement } {
  const copy = useCopy();
  const saved = useSaved();
  const catalog = useCatalog();
  const openSheet = useFolderSheet();
  const [menu, setMenu] = useState<MenuSpec | null>(null);

  const openGameMenu = (item: SavedGame) => {
    const game: CatalogGame | undefined =
      catalog.status === 'ready' ? catalog.data.catalog.games.find((g) => g.appid === item.appid) : undefined;
    const remove = folder === 'all'
      ? { label: copy.removeFromSaved, onPress: () => saved.unsave(item.appid) }
      : { label: copy.removeFromFolder, onPress: () => saved.setFolders(item.appid, item.folders.filter((id) => id !== folder)) };
    setMenu({
      title: game?.name ?? item.name,
      actions: [
        remove,
        // The folder sheet needs the full catalog entry, so games that left the catalog cannot be organized.
        ...(game ? [{ label: copy.folders, onPress: () => openSheet(game) }] : []),
      ],
    });
  };

  return { openGameMenu, menuElement: <ActionMenu menu={menu} onClose={() => setMenu(null)} /> };
}
