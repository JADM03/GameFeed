import type { CatalogGame } from '@shared/catalog';
import { useProfile } from '../feed/ProfileProvider';
import { useCopy } from '../settings/SettingsProvider';
import { openStorePage } from '../steam/storePage';
import { GameButton } from './GameButton';
import { WideButton } from './WideButton';

/** Games whose press already reached the profile in this session. */
const recorded = new Set<number>();

/**
 * For a game that is not out yet, in place of the cart: opens its Steam page, where the wishlist is. Whether it was
 * added there cannot be known, so the button never changes. `rail` is the feed icon; `wide` has its text.
 */
export function WishlistButton({ game, variant = 'rail' }: { game: CatalogGame; variant?: 'rail' | 'wide' }) {
  const copy = useCopy();
  const { record } = useProfile();
  const press = () => {
    if (!recorded.has(game.appid)) {
      recorded.add(game.appid);
      record('interested', game.genres);
    }
    openStorePage(game.appid);
  };
  if (variant === 'wide') return <WideButton icon="star-outline" label={copy.wishlist} onPress={press} />;
  return <GameButton icon="star-outline" size={26} label={copy.wishlist} onPress={press} />;
}
