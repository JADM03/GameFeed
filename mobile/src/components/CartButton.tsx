import type { CatalogGame, PriceEntry } from '@shared/catalog';
import { useCart } from '../cart/CartProvider';
import { useCopy } from '../settings/SettingsProvider';
import { colors } from '../theme';
import { GameButton, type GameButtonVariant } from './GameButton';
import { useToast } from './Toast';

interface Props { game: CatalogGame; price?: PriceEntry; currency: string; variant?: GameButtonVariant }

/** Adds the game to the cart with its region price; once it is there, pressing only says so. */
export function CartButton({ game, price, currency, variant = 'rail' }: Props) {
  const copy = useCopy();
  const cart = useCart();
  const toast = useToast();
  const inCart = cart.has(game.appid);
  return (
    <GameButton
      variant={variant}
      icon={inCart ? 'cart' : 'cart-outline'}
      size={variant === 'rail' ? 26 : 24}
      color={inCart ? colors.accent : colors.white}
      label={inCart ? copy.inCart : copy.addToCart}
      onPress={() => { if (inCart) toast.show(copy.alreadyInCart); else cart.add(game, price, currency); }}
    />
  );
}
