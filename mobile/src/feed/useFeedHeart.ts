import type { CatalogGame } from '@shared/catalog';
import { useCallback } from 'react';
import { useToast } from '../components/Toast';
import { useSaved } from '../saved/SavedProvider';
import { INTERESTED } from '../saved/saved';
import { useCopy } from '../settings/SettingsProvider';
import { useLikes } from '../social/LikesProvider';
import { useProfile } from './ProfileProvider';

export interface FeedHeart {
  filled: boolean;
  /** Fills or empties the heart. */
  toggle(): void;
  /** Fills what is missing and never removes anything (the double tap). */
  add(): void;
}

/** The feed heart of one game: a like in For you; a like plus «Interested» in Discover. */
export function useFeedHeart(game: CatalogGame, discover: boolean): FeedHeart {
  const likes = useLikes();
  const { state, saveInterested, unsaveInterested } = useSaved();
  const { record, markSeen } = useProfile();
  const toast = useToast();
  const copy = useCopy();
  const liked = likes.isLiked(game.appid);
  const saved = state.games[String(game.appid)];
  const interested = discover && !!saved && !saved.deleted && saved.folders.includes(INTERESTED);

  const markInterested = useCallback(() => {
    record('interested', game.genres);
    saveInterested(game);
    markSeen(game.appid);
    toast.show(copy.savedToInterested);
  }, [record, saveInterested, markSeen, toast, copy, game]);

  const filled = discover ? liked || interested : liked;

  const toggle = useCallback(() => {
    if (!discover) { likes.toggle(game); return; }
    if (filled) {
      if (liked) likes.toggle(game);
      if (interested) unsaveInterested(game.appid);
      return;
    }
    likes.toggle(game);
    markInterested();
  }, [discover, filled, liked, interested, likes, game, unsaveInterested, markInterested]);

  const add = useCallback(() => {
    if (!liked) likes.toggle(game);
    if (discover && !interested) markInterested();
  }, [discover, liked, interested, likes, game, markInterested]);

  return { filled, toggle, add };
}
