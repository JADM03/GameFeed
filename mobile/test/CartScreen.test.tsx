import { Linking } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import type { RegionPrices } from '@shared/catalog';
import CartScreen from '../app/cart';
import type { CartState } from '../src/cart/cart';
import { CatalogDataProvider } from '../src/data/CatalogDataProvider';
import { formatMoney } from '../src/format';
import { en as copy } from '../src/i18n/strings';
import { fakeFetch, game, item, memoryStore, renderWithSettings } from './helpers';

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, replace: jest.fn(), canGoBack: () => true }),
}));

const games = [
  game({ appid: 10, name: 'Alpha' }),
  game({ appid: 11, name: 'Beta' }),
  game({ appid: 12, name: 'Gamma' }),
];
const pricesUs: RegionPrices = {
  version: 1, region: 'us', currency: 'USD', generatedAt: '2026-12-10T00:00:00Z',
  prices: {
    '10': { initial: 2000, final: 1500, discountPercent: 25, formatted: '$15.00' },
    '11': { initial: 1000, final: 1000, discountPercent: 0, formatted: '$10.00' },
    '12': { initial: 900, final: 900, discountPercent: 0, formatted: '$9.00' },
  },
};

function renderCart(state: CartState) {
  const fetchFn = fakeFetch({ '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games }, '/prices/us.json': pricesUs });
  return renderWithSettings(
    <CatalogDataProvider region="us" deps={{ fetchFn, store: memoryStore() }}>
      <CartScreen />
    </CatalogDataProvider>,
    { cartStore: memoryStore({ 'cart:v1': JSON.stringify(state) }) },
  );
}

beforeEach(() => { mockPush.mockClear(); mockBack.mockClear(); });

test('cart screen: current prices, total, price-at-add comparison only in same currency', async () => {
  await renderCart({
    // Cheaper now, same currency: shows what it cost when added.
    '10': item(10, { name: 'Alpha', addedAt: 4, priceAtAdd: { final: 2000, currency: 'USD', formatted: '$20.00' } }),
    // Added in another currency: never compared.
    '11': item(11, { name: 'Beta', addedAt: 3, priceAtAdd: { final: 3000, currency: 'EUR', formatted: '30,00 €' } }),
    // More expensive now: no comparison; already taken to Steam.
    '12': item(12, { name: 'Gamma', addedAt: 2, priceAtAdd: { final: 500, currency: 'USD', formatted: '$5.00' }, carriedAt: 9 }),
    // No longer in the catalog: still listed, without price, out of the total.
    '13': item(13, { name: 'Gone', addedAt: 1 }),
  });

  expect(await screen.findByText('$15.00')).toBeTruthy();
  expect(screen.getByText('Alpha')).toBeTruthy();
  expect(screen.getByText('Gone')).toBeTruthy();
  expect(screen.getByText('$10.00')).toBeTruthy();
  expect(screen.getByText(copy.addedAt('$20.00'))).toBeTruthy();
  expect(screen.queryByText(copy.addedAt('30,00 €'))).toBeNull();
  expect(screen.queryByText(copy.addedAt('$5.00'))).toBeNull();
  expect(screen.getAllByText(copy.carried)).toHaveLength(1);
  expect(screen.getByText(formatMoney(1500 + 1000 + 900, 'USD'))).toBeTruthy();
  expect(screen.getByText(copy.noPriceInRegion(1))).toBeTruthy();

  await fireEvent.press(screen.getByLabelText(copy.takeToSteam));
  await fireEvent.press(screen.getByLabelText(copy.continue));
  expect(mockPush).toHaveBeenCalledWith('/steam?appids=10,11,12,13');

  await fireEvent.press(screen.getAllByLabelText(copy.removeFromCart)[1]);
  expect(screen.queryByText('Beta')).toBeNull();
  expect(screen.getByText(formatMoney(1500 + 900, 'USD'))).toBeTruthy();
});

test('free games count in the total as zero and are not reported as missing a price', async () => {
  const fetchFn = fakeFetch({
    '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games: [game({ appid: 20, name: 'Freebie', isFree: true })] },
    '/prices/us.json': { ...pricesUs, prices: {} },
  });
  await renderWithSettings(
    <CatalogDataProvider region="us" deps={{ fetchFn, store: memoryStore() }}>
      <CartScreen />
    </CatalogDataProvider>,
    { cartStore: memoryStore({ 'cart:v1': JSON.stringify({ '20': item(20, { name: 'Freebie' }) }) }) },
  );
  expect(await screen.findByText(copy.free)).toBeTruthy();
  expect(screen.getByText(formatMoney(0, 'USD'))).toBeTruthy();
  expect(screen.queryByText(copy.noPriceInRegion(1))).toBeNull();
});

test('empty cart shows the empty message and no Steam button', async () => {
  await renderCart({ '10': item(10, { name: 'Alpha', deleted: true }) });
  expect(await screen.findByText(copy.cartEmpty)).toBeTruthy();
  expect(screen.getByText('Double tap a trailer or add games from their details.')).toBeTruthy();
  expect(screen.queryByLabelText(copy.takeToSteam)).toBeNull();
  await fireEvent.press(screen.getByLabelText(copy.back));
  expect(mockBack).toHaveBeenCalled();
});

const twoItems = { '10': item(10, { name: 'Alpha', addedAt: 2 }), '11': item(11, { name: 'Beta', addedAt: 1 }) };

test('each game can be opened in steam', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await renderCart(twoItems);
  await screen.findByText('Alpha');
  const buttons = screen.getAllByLabelText(copy.openInSteam);
  expect(buttons).toHaveLength(2);
  await fireEvent.press(buttons[0]);
  expect(open).toHaveBeenCalledWith('https://store.steampowered.com/app/10');
  open.mockRestore();
});

test('add all shows the notice first', async () => {
  await renderCart(twoItems);
  await fireEvent.press(await screen.findByLabelText(copy.takeToSteam));
  expect(screen.getByText(copy.steamNoticeTitle)).toBeTruthy();
  expect(screen.getByText(copy.steamNoticeBody)).toBeTruthy();
  expect(mockPush).not.toHaveBeenCalled();
});

test('continue goes to the guided page', async () => {
  await renderCart(twoItems);
  await fireEvent.press(await screen.findByLabelText(copy.takeToSteam));
  await fireEvent.press(screen.getByLabelText(copy.continue));
  expect(mockPush).toHaveBeenCalledWith('/steam?appids=10,11');
});

test('cancel stays', async () => {
  await renderCart(twoItems);
  await fireEvent.press(await screen.findByLabelText(copy.takeToSteam));
  await fireEvent.press(screen.getByText(copy.cancel));
  expect(mockPush).not.toHaveBeenCalled();
  expect(screen.queryByText(copy.steamNoticeTitle)).toBeNull();
  expect(screen.getByText('Alpha')).toBeTruthy();
  expect(screen.getByText('Beta')).toBeTruthy();
});
