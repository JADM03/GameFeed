import type { CatalogGame } from '@shared/catalog';
import { useCallback, useRef } from 'react';
import { isFullAccount } from '../auth/account';
import { useReadySession } from '../auth/AuthProvider';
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
  const full = isFullAccount(useReadySession());
  const liked = likes.isLiked(game.appid);
  const saved = state.games[String(game.appid)];
  const interested = discover && !!saved && !saved.deleted && saved.folders.includes(INTERESTED);
  // What the heart holds as far as the taps made so far know, so taps in the same render stay consistent.
  const likedRef = useRef(liked);
  const interestedRef = useRef(interested);
  likedRef.current = liked;
  interestedRef.current = interested;
  // The profile hears about each game once, however often its heart is refilled.
  const recorded = useRef(new Set<number>());

  const like = useCallback(() => {
    likes.toggle(game);
    // A gated account gets the account notice from the like itself and nothing is written.
    if (full) likedRef.current = !likedRef.current;
  }, [likes, game, full]);

  const markInterested = useCallback(() => {
    if (!recorded.current.has(game.appid)) {
      recorded.current.add(game.appid);
      record('interested', game.genres);
    }
    saveInterested(game);
    markSeen(game.appid);
    interestedRef.current = true;
    // Without a like to report, the account notice stays on screen.
    if (full) toast.show(copy.savedToInterested);
  }, [record, saveInterested, markSeen, toast, copy, game, full]);

  const filled = discover ? liked || interested : liked;

  const toggle = useCallback(() => {
    if (!discover) { likes.toggle(game); return; }
    if (likedRef.current || interestedRef.current) {
      if (likedRef.current) like();
      if (interestedRef.current) { unsaveInterested(game.appid); interestedRef.current = false; }
      return;
    }
    like();
    markInterested();
  }, [discover, likes, game, like, unsaveInterested, markInterested]);

  const add = useCallback(() => {
    if (!likedRef.current) like();
    if (discover && !interestedRef.current) markInterested();
  }, [discover, like, markInterested]);

  return { filled, toggle, add };
}
