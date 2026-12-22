import { act, fireEvent, screen } from '@testing-library/react-native';
import * as expoVideo from 'expo-video';
import { router } from 'expo-router';
import { Dimensions, FlatList } from 'react-native';
import { en as copy } from '../src/i18n/strings';
import { game, savedGame } from './helpers';
import { VIEWER_SCREEN_OPTIONS } from '../app/_layout';
import { renderApp, savedApi } from './routerHarness';

jest.mock('../src/steam/storeApi', () => ({ ...jest.requireActual('../src/steam/storeApi'), fetchLiveGame: jest.fn(async () => ({ kind: 'failed' })) }));

const { players, resetPlayers } = expoVideo as unknown as typeof import('../__mocks__/expo-video');

const ids = [10, 11, 12, 13, 14];
const catalogGames = ids.filter((id) => id !== 13).map((id) => game({ appid: id, name: `G${id}` }));
const width = Dimensions.get('window').width;

/** Seeds the saved games (newest first: 10, 11, ...) in the folder 'zelda' and returns its id. */
async function seed(appids: number[] = ids) {
  let zelda = '';
  await act(async () => {
    zelda = savedApi.createFolder('Zelda')!;
    appids.forEach((id, i) => savedApi.restore(savedGame(id, { name: `G${id}`, savedAt: 1000 - i, folders: [zelda], updatedAt: 1 })));
  });
  return zelda;
}

/** Renders the folder grid, seeds the saved games, then opens the viewer the way a tap or an old link would. */
async function openViewer(appid: number, appids?: number[]) {
  await renderApp('/saved/all', { games: catalogGames });
  await seed(appids);
  await act(async () => { router.push(`/saved/all/${appid}`); });
}
const swipeTo = (page: number) =>
  fireEvent(screen.getByTestId('viewer-list'), 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: page * width, y: 0 } } });
/** Players still mounted (not released) that are playing. */
const playing = () => players.filter((p) => p.playing && p.release.mock.calls.length === 0).length;

beforeEach(() => resetPlayers());

test('tapping a game in a folder opens the viewer on that game, with 2 / 5', async () => {
  await renderApp('/saved/all', { games: catalogGames });
  await seed();
  await fireEvent.press(await screen.findByText('G11'));
  expect(await screen.findByText(copy.pagerPosition(2, 5))).toBeTruthy();
});

test('swiping horizontally moves to the next and previous game', async () => {
  await openViewer(10);
  expect(await screen.findByText(copy.pagerPosition(1, 5))).toBeTruthy();
  await swipeTo(1);
  expect(screen.getByText(copy.pagerPosition(2, 5))).toBeTruthy();
  await swipeTo(0);
  expect(screen.getByText(copy.pagerPosition(1, 5))).toBeTruthy();
});

test('only the visible page plays', async () => {
  await openViewer(10);
  expect(await screen.findByText(copy.pagerPosition(1, 5))).toBeTruthy();
  await act(async () => { players.forEach((p) => p.setStatus('readyToPlay')); });
  expect(players.filter((p) => p.release.mock.calls.length === 0).length).toBeGreaterThanOrEqual(2);
  expect(playing()).toBe(1);
  await swipeTo(1);
  await act(async () => { players.forEach((p) => p.setStatus('readyToPlay')); });
  expect(playing()).toBe(1);
  expect(screen.getByText(copy.pagerPosition(2, 5))).toBeTruthy();
});

test('removing the visible game from the folder moves to the next one; an empty folder closes the viewer', async () => {
  await openViewer(10, [10, 11]);
  expect(await screen.findByText(copy.pagerPosition(1, 2))).toBeTruthy();
  await act(async () => { savedApi.unsave(10); });
  expect(screen.getByText(copy.pagerPosition(1, 1))).toBeTruthy();
  expect(screen.getAllByText('G11').length).toBeGreaterThan(0);
  await act(async () => { savedApi.unsave(11); });
  expect(screen.queryByText(copy.pagerPosition(1, 1))).toBeNull();
  expect(screen.getByText(copy.savedEmptyHint)).toBeTruthy();
});

test('a sync that removes another game keeps the same game on screen', async () => {
  await openViewer(12);
  expect(await screen.findByText(copy.pagerPosition(3, 5))).toBeTruthy();
  await act(async () => { savedApi.unsave(10); });
  expect(screen.getByText(copy.pagerPosition(2, 4))).toBeTruthy();
  expect(screen.getAllByText('G12').length).toBeGreaterThan(0);
  await act(async () => { savedApi.unsave(14); });
  expect(screen.getByText(copy.pagerPosition(2, 3))).toBeTruthy();
});

test('opening the viewer on a game not in the folder starts at the first game', async () => {
  await openViewer(999);
  expect(await screen.findByText(copy.pagerPosition(1, 5))).toBeTruthy();
  expect(screen.getAllByText('G10').length).toBeGreaterThan(0);
});

test('a game missing from the catalog shows its saved card in the viewer', async () => {
  await openViewer(13);
  expect(await screen.findByText(copy.pagerPosition(4, 5))).toBeTruthy();
  expect(await screen.findByText(copy.notInCatalog)).toBeTruthy();
});

test('a sync that adds a game before the visible one keeps the same game on screen', async () => {
  await openViewer(11, [11, 12, 13]);
  expect(await screen.findByText(copy.pagerPosition(1, 3))).toBeTruthy();
  await act(async () => { savedApi.restore(savedGame(10, { name: 'G10', savedAt: 5000, updatedAt: 2 })); });
  expect(screen.getByText(copy.pagerPosition(2, 4))).toBeTruthy();
  expect(screen.getAllByText('G11').length).toBeGreaterThan(0);
});

describe('realigning the list', () => {
  afterEach(() => jest.restoreAllMocks());

  test('removing another game re-syncs the scroll position before paint, without animation; a swipe does not', async () => {
    await openViewer(12);
    expect(await screen.findByText(copy.pagerPosition(3, 5))).toBeTruthy();
    const spy = jest.spyOn(FlatList.prototype, 'scrollToIndex');
    await swipeTo(3);
    expect(screen.getByText(copy.pagerPosition(4, 5))).toBeTruthy();
    expect(spy).not.toHaveBeenCalled();
    await swipeTo(2);
    await act(async () => { savedApi.unsave(10); });
    expect(screen.getByText(copy.pagerPosition(2, 4))).toBeTruthy();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ index: 1, animated: false });
  });
});

test('the viewer is a normal stack screen that slides up and swipes down, not a modal', () => {
  expect(VIEWER_SCREEN_OPTIONS).toEqual({ animation: 'slide_from_bottom', gestureDirection: 'vertical', fullScreenGestureEnabled: true });
  expect(VIEWER_SCREEN_OPTIONS).not.toHaveProperty('presentation');
});

test('a toast shown from the viewer is rendered', async () => {
  await openViewer(10);
  expect(await screen.findByText(copy.pagerPosition(1, 5))).toBeTruthy();
  await fireEvent.press((await screen.findAllByLabelText(copy.saved))[0]);
  expect(await screen.findByText(copy.removedFromSaved)).toBeTruthy();
});

/** Opens the viewer inside the real folder 'zelda' (not 'all'), the way a tap on the folder grid does. */
async function openFolderViewer(appid: number, appids: number[] = ids) {
  await renderApp('/saved/all', { games: catalogGames });
  const zelda = await seed(appids);
  await act(async () => { router.push(`/saved/${zelda}/${appid}`); });
  return zelda;
}

test('in a real folder, the menu removes the game from this folder and moves to the next one', async () => {
  const zelda = await openFolderViewer(10, [10, 11, 12]);
  expect(await screen.findByText(copy.pagerPosition(1, 3))).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(copy.gameMenu));
  await fireEvent.press(await screen.findByText(copy.removeFromFolder));
  expect(screen.getByText(copy.pagerPosition(1, 2))).toBeTruthy();
  expect(screen.getAllByText('G11').length).toBeGreaterThan(0);
  // The game is only out of the folder: it is still saved.
  expect(savedApi.state.games['10'].deleted).toBeFalsy();
  expect(savedApi.state.games['10'].folders).not.toContain(zelda);
});

test('deleting the folder closes the viewer', async () => {
  const zelda = await openFolderViewer(10, [10, 11]);
  expect(await screen.findByText(copy.pagerPosition(1, 2))).toBeTruthy();
  await act(async () => { savedApi.deleteFolder(zelda); });
  expect(screen.queryByText(copy.pagerPosition(1, 2))).toBeNull();
  expect(screen.queryByTestId('viewer-list')).toBeNull();
});

test('dragging the timeline locks the horizontal pager until release', async () => {
  await openViewer(10);
  expect(await screen.findByText(copy.pagerPosition(1, 5))).toBeTruthy();
  const enabled = () => screen.getByTestId('viewer-list').props.scrollEnabled !== false;
  const [visible] = players;
  visible.duration = 100;
  await act(async () => { visible.setStatus('readyToPlay'); });
  const bar = screen.getAllByTestId('timeline')[0];
  await fireEvent(bar, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 200, height: 28 } } });
  expect(enabled()).toBe(true);
  await fireEvent(bar, 'responderGrant', { nativeEvent: { locationX: 100 } });
  expect(enabled()).toBe(false);
  await fireEvent(bar, 'responderRelease', { nativeEvent: { locationX: 100 } });
  expect(enabled()).toBe(true);
});
