import { act, fireEvent, screen, waitFor, within } from 'expo-router/testing-library';
import type { CatalogGame } from '@shared/catalog';
import { en as copy, es } from '../src/i18n/strings';
import { game } from './helpers';
import { searchStore } from '../src/steam/storeApi';
import { renderApp } from './routerHarness';
import { clearSearchMemo } from '../src/search/searchMemo';

jest.mock('../src/steam/storeApi', () => ({ ...jest.requireActual('../src/steam/storeApi'), searchStore: jest.fn().mockResolvedValue([]) }));
const mockSearch = searchStore as jest.MockedFunction<typeof searchStore>;
beforeEach(() => { mockSearch.mockReset().mockResolvedValue([]); clearSearchMemo(); });

const games: CatalogGame[] = [
  game({ appid: 10, name: 'Zelda Quest', genres: ['Role Playing'], isFree: true }),
  game({ appid: 11, name: 'Quest Zero', genres: ['Action'], isFree: true }),
];

async function openSearch() {
  const app = await renderApp('/search', { games });
  const input = await screen.findByPlaceholderText(copy.searchPlaceholder);
  return { app, input };
}

test('autofocuses the input and lists every category when blank', async () => {
  const { input } = await openSearch();
  expect(input.props.autoFocus).toBe(true);
  expect(screen.getByText(copy.categoriesTitle)).toBeTruthy();
  expect(screen.getByText(copy.chips.sale)).toBeTruthy();
  expect(screen.getByText('Action')).toBeTruthy();
  expect(screen.queryByText('Zelda Quest')).toBeNull();
});

test('hidden gems open the list and their category', async () => {
  await renderApp('/search', { games: [...games, game({ appid: 12, name: 'Little One', isFree: true, reviewCount: 300, positive: 95 })] });
  await fireEvent.press(await screen.findByRole('button', { name: copy.chips.gems }));
  expect(screen).toHavePathname('/category/gems');
  expect(await screen.findByText(copy.chips.gems)).toBeTruthy();
});

test('tapping a category opens /category/<key>', async () => {
  await openSearch();
  await fireEvent.press(screen.getByRole('button', { name: copy.chips.new }));
  expect(screen).toHavePathname('/category/new');
});

test('a genre with spaces opens its category and keeps the name', async () => {
  await openSearch();
  await fireEvent.press(screen.getByRole('button', { name: 'Role Playing' }));
  expect(screen).toHavePathname('/category/genre:Role Playing');
  expect(await screen.findByText('Role Playing')).toBeTruthy();
});

test('typing finds games and categories, and tapping a game opens the search feed', async () => {
  const { input } = await openSearch();
  await fireEvent.changeText(input, 'QUEST');
  expect(screen.getByRole('button', { name: 'Zelda Quest' })).toBeTruthy();
  expect(screen.queryByText(copy.categoriesTitle)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Quest Zero' }));
  expect(screen).toHavePathname('/search-feed');
});

test('in Spanish a genre is found by either name', async () => {
  const { search } = jest.requireActual('../src/feed/search') as typeof import('../src/feed/search');
  const label = () => `${es.genre('Racing')} Racing`;
  const args = { games: [], prices: { version: 1 as const, region: 'us', currency: 'USD', generatedAt: '', prices: {} }, platform: 'native' as const, categories: [{ kind: 'genre' as const, genre: 'Racing' }], label };
  for (const q of ['carre', 'racing']) expect(search(q, args).categories).toHaveLength(1);
});

test('shows "No results for …"', async () => {
  const { input } = await openSearch();
  await fireEvent.changeText(input, ' zzz ');
  expect(await screen.findByText(copy.noResults('zzz'))).toBeTruthy();
});

test('the back button leaves the search', async () => {
  await openSearch();
  await act(async () => { await fireEvent.press(screen.getByRole('button', { name: copy.back })); });
  expect(screen).toHavePathname('/');
});

const steamHit = { appid: 900, name: 'Questline Online', image: 'https://img/900.jpg', price: { initial: 1999, final: 999, discountPercent: 50, formatted: '$9.99' }, currency: 'USD', tags: ['RPG'], free: false };

test('shows On Steam hits below catalog games', async () => {
  mockSearch.mockResolvedValue([steamHit]);
  const { input } = await openSearch();
  await fireEvent.changeText(input, 'quest');
  expect(await screen.findByText(copy.onSteam)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Questline Online' })).toBeTruthy();
  expect(screen.getByText('$9.99')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Zelda Quest' })).toBeTruthy();
  expect(mockSearch.mock.calls[0].slice(0, 3)).toEqual(['quest', 'us', 'english']);
});

test('tapping a result opens the search feed for that game', async () => {
  mockSearch.mockResolvedValue([steamHit]);
  const { input } = await openSearch();
  await fireEvent.changeText(input, 'quest');
  await fireEvent.press(await screen.findByRole('button', { name: 'Questline Online' }));
  expect(screen).toHavePathname('/search-feed');
  expect(screen).toHaveSearchParams({ mode: 'game', appid: '900' });
});

test('tapping a catalog game opens the search feed for that game', async () => {
  const { input } = await openSearch();
  await fireEvent.changeText(input, 'quest');
  await fireEvent.press(screen.getByRole('button', { name: 'Quest Zero' }));
  expect(screen).toHaveSearchParams({ mode: 'game', appid: '11' });
});

test('submitting opens the search feed for the query', async () => {
  const { input } = await openSearch();
  await fireEvent.changeText(input, ' quest & more ');
  await fireEvent(input, 'submitEditing');
  expect(screen).toHavePathname('/search-feed');
  expect(screen).toHaveSearchParams({ mode: 'query', q: 'quest & more' });
});

test('submitting a blank query does nothing', async () => {
  const { input } = await openSearch();
  await fireEvent.changeText(input, '   ');
  await fireEvent(input, 'submitEditing');
  expect(screen).toHavePathname('/search');
});

test('works with the catalog alone when the store fails', async () => {
  mockSearch.mockRejectedValue(new Error('offline'));
  const { input } = await openSearch();
  await fireEvent.changeText(input, 'quest');
  expect(screen.getByRole('button', { name: 'Zelda Quest' })).toBeTruthy();
  await waitFor(() => expect(mockSearch).toHaveBeenCalled());
  await act(async () => {});
  expect(screen.queryByText(copy.onSteam)).toBeNull();
  expect(screen.getByRole('button', { name: 'Zelda Quest' })).toBeTruthy();
});

test('a free store hit says Free instead of showing no price', async () => {
  mockSearch.mockResolvedValue([{ ...steamHit, price: null, currency: null, free: true }]);
  const { input } = await openSearch();
  await fireEvent.changeText(input, 'quest');
  const row = await screen.findByRole('button', { name: 'Questline Online' });
  expect(within(row).getByText(copy.free)).toBeTruthy();
});
