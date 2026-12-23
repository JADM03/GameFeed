import { Ionicons } from '@expo/vector-icons';
import type { CatalogGame, RegionPrices } from '@shared/catalog';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { estimateTotal, type CartItem } from '../src/cart/cart';
import { useCart } from '../src/cart/CartProvider';
import { ActionMenu } from '../src/components/ActionMenu';
import { PriceLine } from '../src/components/GameOverlay';
import { SteamButton } from '../src/components/SteamButton';
import { useCatalog } from '../src/data/CatalogDataProvider';
import { formatMoney } from '../src/format';
import { useCopy } from '../src/settings/SettingsProvider';

export { ErrorBoundary } from '../src/components/ScreenError';

export default function CartScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const cart = useCart();
  const catalog = useCatalog();
  const [notice, setNotice] = useState(false);
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const data = catalog.status === 'ready' ? catalog.data : null;
  const gamesById = new Map<number, CatalogGame>((data?.catalog.games ?? []).map((g) => [g.appid, g]));
  const items = cart.items;
  const total = data ? estimateTotal(items, data.prices) : null;
  // Free games have no price on purpose: they are not "missing" one.
  const freeCount = items.filter((i) => gamesById.get(i.appid)?.isFree && !data?.prices.prices[String(i.appid)]).length;
  const withoutPrice = total ? total.excluded - freeCount : 0;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable style={styles.iconButton} onPress={goBack} accessibilityRole="button" accessibilityLabel={copy.back} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color="#fff" />
        </Pressable>
        <Text style={styles.title}>{copy.cart}</Text>
      </View>

      {items.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="cart-outline" size={48} color="rgba(255,255,255,0.5)" />
          <Text style={styles.emptyTitle}>{copy.cartEmpty}</Text>
          <Text style={styles.emptyHint}>{copy.cartEmptyHint}</Text>
        </View>
      ) : (
        <>
          <FlatList
            data={items}
            keyExtractor={(i) => String(i.appid)}
            contentContainerStyle={styles.list}
            renderItem={({ item }) => (
              <CartRow item={item} game={gamesById.get(item.appid)} prices={data?.prices ?? null} onRemove={() => cart.remove(item.appid)} />
            )}
          />
          <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
            {total && (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>{copy.estimatedTotal}</Text>
                <Text style={styles.totalAmount}>{formatMoney(total.amount, total.currency)}</Text>
              </View>
            )}
            {withoutPrice > 0 && <Text style={styles.note}>{copy.noPriceInRegion(withoutPrice)}</Text>}
            <Pressable
              style={styles.steamButton}
              onPress={() => setNotice(true)}
              accessibilityRole="button"
              accessibilityLabel={copy.takeToSteam}
            >
              <Ionicons name="logo-steam" size={22} color="#000" />
              <Text style={styles.steamText}>{copy.takeToSteam}</Text>
            </Pressable>
          </View>
        </>
      )}
      <ActionMenu
        menu={notice ? {
          title: copy.steamNoticeTitle,
          message: copy.steamNoticeBody,
          actions: [{ label: copy.continue, onPress: () => router.push(`/steam?appids=${items.map((i) => i.appid).join(',')}`) }],
        } : null}
        onClose={() => setNotice(false)}
      />
    </View>
  );
}

function CartRow({ item, game, prices, onRemove }: { item: CartItem; game?: CatalogGame; prices: RegionPrices | null; onRemove(): void }) {
  const copy = useCopy();
  const price = game && prices ? prices.prices[String(item.appid)] : undefined;
  // Only compared in the same currency, and only shown when the game is cheaper now.
  const was = item.priceAtAdd;
  const cheaperNow = !!was && !!price && !!prices && was.currency === prices.currency && price.final < was.final;
  return (
    <View style={styles.row}>
      <Image source={{ uri: game?.headerImage ?? item.headerImage }} style={styles.thumb} contentFit="cover" />
      <View style={styles.rowBody}>
        <Text style={styles.name} numberOfLines={2}>{game?.name ?? item.name}</Text>
        {game && prices && <PriceLine game={game} price={price} currency={prices.currency} />}
        {cheaperNow && <Text style={styles.was}>{copy.addedAt(formatMoney(was.final, was.currency))}</Text>}
        {item.carriedAt !== null && (
          <View style={styles.carried}>
            <Ionicons name="checkmark-circle" size={14} color="#a4d007" />
            <Text style={styles.carriedText}>{copy.carried}</Text>
          </View>
        )}
      </View>
      <SteamButton appid={item.appid} />
      <Pressable style={styles.iconButton} onPress={onRemove} accessibilityRole="button" accessibilityLabel={copy.removeFromCart} hitSlop={8}>
        <Ionicons name="trash-outline" size={20} color="#fff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
  title: { color: '#fff', fontSize: 22, fontWeight: '700' },
  iconButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  emptyTitle: { color: '#fff', fontSize: 18, fontWeight: '600' },
  emptyHint: { color: 'rgba(255,255,255,0.7)', fontSize: 14, textAlign: 'center' },
  list: { paddingHorizontal: 12, paddingBottom: 12, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)' },
  thumb: { width: 107, height: 50, borderRadius: 6, backgroundColor: '#111' },
  rowBody: { flex: 1, gap: 4 },
  name: { color: '#fff', fontSize: 15, fontWeight: '600' },
  was: { color: 'rgba(255,255,255,0.7)', fontSize: 12 },
  carried: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  carriedText: { color: '#a4d007', fontSize: 12, fontWeight: '600' },
  footer: { paddingHorizontal: 16, paddingTop: 12, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.2)' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  totalLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 15 },
  totalAmount: { color: '#fff', fontSize: 20, fontWeight: '700' },
  note: { color: 'rgba(255,255,255,0.6)', fontSize: 13 },
  steamButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, borderRadius: 12, backgroundColor: '#a4d007', marginTop: 4 },
  steamText: { color: '#000', fontSize: 17, fontWeight: '700' },
});
