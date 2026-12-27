import type { CatalogGame } from '@shared/catalog';
import { useSaved } from '../saved/SavedProvider';
import { useCopy } from '../settings/SettingsProvider';
import { colors } from '../theme';
import { useSaveAction } from './FolderSheet';
import { GameButton, type GameButtonVariant } from './GameButton';

/** The bookmark, drawn from whether the game is saved. */
export function BookmarkButton({ saved, onPress, variant = 'rail' }: { saved: boolean; onPress(): void; variant?: GameButtonVariant }) {
  const copy = useCopy();
  return (
    <GameButton
      variant={variant}
      icon={saved ? 'bookmark' : 'bookmark-outline'}
      size={variant === 'rail' ? 26 : 24}
      color={saved ? colors.accent : colors.white}
      label={saved ? copy.saved : copy.save}
      selected={saved}
      onPress={onPress}
    />
  );
}

/** Saves or unsaves a game of the catalog, and offers its folders. */
export function SaveButton({ game, variant }: { game: CatalogGame; variant?: GameButtonVariant }) {
  const { isSaved } = useSaved();
  const toggle = useSaveAction();
  return <BookmarkButton saved={isSaved(game.appid)} onPress={() => toggle(game)} variant={variant} />;
}
