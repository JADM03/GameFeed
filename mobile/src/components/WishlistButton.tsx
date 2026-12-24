import { Ionicons } from '@expo/vector-icons';
import type { CatalogGame } from '@shared/catalog';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useProfile } from '../feed/ProfileProvider';
import { useCopy } from '../settings/SettingsProvider';
import { openStorePage } from '../steam/storePage';

/** Games whose press already reached the profile in this session. */
const recorded = new Set<number>();

/**
 * For a game that is not out yet, in place of the cart: opens its Steam page, where the wishlist is. Whether it was
 * added there cannot be known, so the button never changes. `rail` is the feed icon; `row` has its text.
 */
export function WishlistButton({ game, variant = 'rail' }: { game: CatalogGame; variant?: 'rail' | 'row' }) {
  const copy = useCopy();
  const { record } = useProfile();
  const press = () => {
    if (!recorded.has(game.appid)) {
      recorded.add(game.appid);
      record('interested', game.genres);
    }
    openStorePage(game.appid);
  };
  const row = variant === 'row';
  return (
    <Pressable style={row ? styles.row : styles.rail} onPress={press} accessibilityRole="button" accessibilityLabel={copy.wishlist} hitSlop={8}>
      <Ionicons name="star-outline" size={row ? 22 : 26} color={row ? '#000' : '#fff'} />
      {row && <Text style={styles.rowText}>{copy.wishlist}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rail: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, backgroundColor: '#a4d007' },
  rowText: { color: '#000', fontSize: 17, fontWeight: '700' },
});
