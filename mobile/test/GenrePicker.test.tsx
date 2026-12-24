import { act, fireEvent, screen } from 'expo-router/testing-library';
import type { CatalogGame } from '@shared/catalog';
import { en as copy } from '../src/i18n/strings';
import { loadProfile } from '../src/feed/profileStore';
import * as ranking from '../src/feed/ranking';
import { game, memoryStore } from './helpers';
import { renderApp } from './routerHarness';

const GENRES = ['Action', 'RPG', 'Racing', 'Sports'];
const games: CatalogGame[] = GENRES.flatMap((g, i) => Array.from({ length: 12 }, (_, k) =>
  game({ appid: 100 * (i + 1) + k, name: `${g} ${k}`, genres: [g], isFree: true })));
const chip = (name: string) => screen.getByRole('checkbox', { name });
const checked = (name: string) => chip(name).props.accessibilityState?.checked ?? chip(name).props['aria-checked'];

test('the first time it asks before the feed, and the first batch follows the answer', async () => {
  const build = jest.spyOn(ranking, 'buildBatch');
  await renderApp('/', { games, profileStore: memoryStore() });
  expect(await screen.findByText(copy.genresTitle)).toBeTruthy();
  expect(screen.queryByTestId('feed-list')).toBeNull();
  expect(build).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: copy.genresStart })).toBeDisabled();
  await fireEvent.press(chip('Racing'));
  await fireEvent.press(screen.getByRole('button', { name: copy.genresStart }));
  expect(await screen.findByTestId('feed-list')).toBeTruthy();
  expect(build.mock.calls[0][0].profile).toMatchObject({ weights: { Racing: 3 }, signalCount: 8 });
  build.mockRestore();
});

test('up to three can be chosen and any can be unchosen', async () => {
  await renderApp('/', { games, profileStore: memoryStore() });
  await screen.findByText(copy.genresTitle);
  for (const g of ['Action', 'RPG', 'Racing']) await fireEvent.press(chip(g));
  await fireEvent.press(chip('Sports'));
  expect(checked('Sports')).toBe(false);
  await fireEvent.press(chip('RPG'));
  await fireEvent.press(chip('Sports'));
  expect(['Action', 'RPG', 'Racing', 'Sports'].map(checked)).toEqual([true, false, true, true]);
});

test('"Not now" opens the feed and it is not asked again', async () => {
  const profileStore = memoryStore();
  await renderApp('/', { games, profileStore });
  await fireEvent.press(await screen.findByRole('button', { name: copy.genresSkip }));
  expect(await screen.findByTestId('feed-list')).toBeTruthy();
  expect(await profileStore.getItem('genres:v1')).not.toBeNull();
});

test('someone who already uses the app goes straight to the feed', async () => {
  const profileStore = memoryStore({ 'profile:v1': JSON.stringify({ version: 1, weights: { RPG: 1 }, signalCount: 1, seen: [], hidden: [] }) });
  await renderApp('/', { games, profileStore });
  expect(await screen.findByTestId('feed-list')).toBeTruthy();
  expect(screen.queryByText(copy.genresTitle)).toBeNull();
});

test('a catalog without genres does not ask', async () => {
  await renderApp('/', { games: [game({ appid: 1, isFree: true })], profileStore: memoryStore() });
  expect(await screen.findByTestId('feed-list')).toBeTruthy();
});

test('from Settings it saves the choice and goes back', async () => {
  jest.useFakeTimers();
  try {
    const profileStore = memoryStore({ 'genres:v1': '1' });
    await renderApp('/genres', { games, profileStore });
    expect(await screen.findByText(copy.genresTitle)).toBeTruthy();
    expect(screen.queryByRole('button', { name: copy.genresSkip })).toBeNull();
    await fireEvent.press(chip('Sports'));
    await fireEvent.press(screen.getByRole('button', { name: copy.genresSave }));
    expect(screen).toHavePathname('/');
    expect(screen.getByText(copy.genresSaved)).toBeTruthy();
    await act(async () => { jest.advanceTimersByTime(1100); });
    expect((await loadProfile(profileStore)).weights).toEqual({ Sports: 3 });
  } finally { jest.useRealTimers(); }
});
