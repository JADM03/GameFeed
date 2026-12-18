import { Ionicons } from '@expo/vector-icons';
import type { CatalogGame, PriceEntry } from '@shared/catalog';
import { Pressable, StyleSheet } from 'react-native';
import { useCart } from '../cart/CartProvider';
import { useCopy } from '../settings/SettingsProvider';
import { useToast } from './Toast';

const GREEN = '#a4d007';

/** Adds the game to the cart with its region price; once it is there, pressing only says so. */
export function CartButton({ game, price, currency, variant = 'rail' }: { game: CatalogGame; price?: PriceEntry; currency: string; variant?: 'rail' | 'icon' }) {
  const copy = useCopy();
  const cart = useCart();
  const toast = useToast();
  const inCart = cart.has(game.appid);
  return (
    <Pressable
      style={variant === 'rail' ? styles.rail : styles.icon}
      onPress={() => { if (inCart) toast.show(copy.alreadyInCart); else cart.add(game, price, currency); }}
      accessibilityRole="button"
      accessibilityLabel={inCart ? copy.inCart : copy.addToCart}
      hitSlop={8}
    >
      <Ionicons name={inCart ? 'cart' : 'cart-outline'} size={26} color={inCart ? GREEN : '#fff'} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rail: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  icon: { alignItems: 'center', justifyContent: 'center' },
});
