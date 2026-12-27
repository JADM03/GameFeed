import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useCatalog } from '../data/CatalogDataProvider';
import { formatMoney } from '../format';
import { isSteamImage, type SharedGame } from '../social/chat';
import { black, colors } from '../theme';

/** A game sent in a chat: image, name and the price in your region when the catalog has it; opens the game page. */
export function GameCard({ game }: { game: SharedGame }) {
  const router = useRouter();
  const catalog = useCatalog();
  const prices = catalog.status === 'ready' ? catalog.data.prices : null;
  const price = prices?.prices[String(game.appid)];
  return (
    <Pressable
      style={styles.card}
      onPress={() => router.push(`/game/${game.appid}`)}
      accessibilityRole="button"
      accessibilityLabel={game.name}
    >
      <Image source={isSteamImage(game.image) ? { uri: game.image } : null} style={styles.image} contentFit="cover" />
      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={2}>{game.name}</Text>
        {prices && price && <Text style={styles.price}>{formatMoney(price.final, prices.currency)}</Text>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { width: 220, borderRadius: 10, overflow: 'hidden', backgroundColor: black(0.35) },
  image: { width: '100%', aspectRatio: 460 / 215, backgroundColor: colors.thumbnail },
  info: { padding: 8, gap: 2 },
  name: { color: colors.white, fontSize: 14, fontWeight: '700' },
  price: { color: colors.accent, fontSize: 13, fontWeight: '600' },
});
