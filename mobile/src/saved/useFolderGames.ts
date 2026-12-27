import { useMemo } from 'react';
import { gamesIn, type SavedGame } from './saved';
import { useSaved } from './SavedProvider';

/** The games of a folder in grid order ('all' = every saved game), live. */
export function useFolderGames(folder: string | 'all'): SavedGame[] {
  const { state } = useSaved();
  return useMemo(() => gamesIn(state, folder), [state, folder]);
}
