import { useEffect } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import * as expoVideo from 'expo-video';
import { ShareSheetContext } from '../src/social/ShareSheetProvider';
import { MuteProvider } from '../src/feed/MuteProvider';
import { GameDetailsView } from '../src/components/GameDetailsView';
import { useSaved } from '../src/saved/SavedProvider';
import { renderWithSettings as render } from './helpers';
import type { RegionPrices } from '@shared/catalog';
import GameDetails from '../app/game/[appid]';
import { en as copy } from '../src/i18n/strings';
import { CatalogDataProvider } from '../src/data/CatalogDataProvider';
import { fetchLiveGame, fetchStoreDetails, type LiveOutcome, type StoreDetails } from '../src/steam/storeApi';
import { modalDismisser, game, fakeFetch, fakeComments, memoryStore } from './helpers';

jest.mock('../src/steam/storeApi', () => ({ ...jest.requireActual('../src/steam/storeApi'), fetchStoreDetails: jest.fn(), fetchLiveGame: jest.fn() }));
const liveMock = fetchLiveGame as jest.MockedFunction<typeof fetchLiveGame>;
const storeMock = fetchStoreDetails as jest.Mock;
const store = (over: Partial<StoreDetails> = {}): StoreDetails => ({ description: '', screenshots: [], developers: [], publishers: [], price: null, currency: null, ...over });

const mockBack = jest.fn();
let mockAppid = '10';
jest.mock('expo-router', () => ({
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ appid: mockAppid }),
  useRouter: () => ({ back: mockBack, replace: jest.fn(), canGoBack: () => true }),
}));

const games = [
  game({ appid: 10, name: 'Released', genres: ['RPG'], categories: ['Single-player'], releaseDateRaw: '3 Mar, 2026', reviewCount: 1234, positive: 96, deck: 3 }),
  game({ appid: 13, name: 'Unpriced', reviewCount: 5 }),
  game({ appid: 11, name: 'Upcoming', comingSoon: true, releaseDateRaw: 'Q2 2027', reviewCount: 0 }),
];
const pricesUs: RegionPrices = {
  version: 1, region: 'us', currency: 'USD', generatedAt: '2026-12-10T00:00:00Z',
  prices: { '10': { initial: 2000, final: 1500, discountPercent: 25, formatted: '$15.00' } },
};

const { players, resetPlayers } = expoVideo as unknown as typeof import('../__mocks__/expo-video');

function SaveOnMount({ saved }: { saved: Parameters<ReturnType<typeof useSaved>['save']>[0] }) {
  const { save } = useSaved();
  useEffect(() => { save(saved); }, [save, saved]);
  return null;
}

let api: ReturnType<typeof useSaved>;
function SaveInInterested({ saved }: { saved: Parameters<ReturnType<typeof useSaved>['save']>[0] }) {
  api = useSaved();
  const { saveInterested } = api;
  useEffect(() => { saveInterested(saved); }, [saveInterested, saved]);
  return null;
}

const gone = game({ appid: 50, name: 'Gone Game', headerImage: 'https://img/gone.jpg' });
const goneNoImage = game({ appid: 51, name: 'Gone Bare', headerImage: '' });

function renderView(appid: number, { active = true, extra }: { active?: boolean; extra?: React.ReactNode } = {}) {
  const fetchFn = fakeFetch({ '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games }, '/prices/us.json': pricesUs });
  return render(
    <MuteProvider>
      <CatalogDataProvider region="us" deps={{ fetchFn, store: memoryStore() }}>
        {extra}
        <GameDetailsView appid={appid} active={active} focused />
      </CatalogDataProvider>
    </MuteProvider>,
  );
}

function renderDetails() {
  const fetchFn = fakeFetch({ '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games }, '/prices/us.json': pricesUs });
  return render(
    <CatalogDataProvider region="us" deps={{ fetchFn, store: memoryStore() }}>
      <MuteProvider><GameDetails /></MuteProvider>
    </CatalogDataProvider>,
  );
}

beforeEach(() => { mockBack.mockClear(); resetPlayers(); storeMock.mockReset(); storeMock.mockResolvedValue(null); liveMock.mockReset(); liveMock.mockResolvedValue({ kind: 'failed' }); });

test('shows the game with price, genres, categories, date and reviews', async () => {
  mockAppid = '10';
  await renderDetails();
  expect(await screen.findByText('Released')).toBeTruthy();
  expect(screen.getByText('$15.00')).toBeTruthy();
  expect(screen.getByText('-25%')).toBeTruthy();
  expect(screen.getByText('RPG')).toBeTruthy();
  expect(screen.getByText('Single-player')).toBeTruthy();
  expect(screen.getByText(/3 Mar, 2026/)).toBeTruthy();
  expect(screen.getByText(copy.reviews(1234, 96))).toBeTruthy();
});

test('upcoming games hide the review count', async () => {
  mockAppid = '11';
  await renderDetails();
  expect(await screen.findByText('Upcoming')).toBeTruthy();
  expect(screen.getByText(copy.comingSoon)).toBeTruthy();
  expect(screen.queryByText(copy.reviews(0))).toBeNull();
});

test('a game nobody knows is not available, with a way back', async () => {
  mockAppid = '999';
  await renderDetails();
  expect(await screen.findByText(copy.notAvailable)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Back'));
  expect(mockBack).toHaveBeenCalled();
});

test('the details button adds the game to the cart and then shows it is in the cart', async () => {
  mockAppid = '10';
  await renderDetails();
  await fireEvent.press(await screen.findByLabelText(copy.addToCart));
  expect(screen.getByLabelText(copy.inCart)).toBeTruthy();
  expect(screen.queryByLabelText(copy.addToCart)).toBeNull();
});

test('has Add to cart and Save buttons', async () => {
  mockAppid = '10';
  await renderDetails();
  expect(await screen.findByLabelText(copy.addToCart)).toBeTruthy();
  const save = screen.getByLabelText(copy.save);
  await fireEvent.press(save);
  expect(screen.getByLabelText(copy.saved)).toBeTruthy();
  expect(screen.getByText(copy.chooseFolder)).toBeTruthy();
});

test('the trailer plays on top in place of the image, and a tap pauses it', async () => {
  await renderView(10);
  expect(await screen.findByTestId('video-view')).toBeTruthy();
  expect(screen.queryByTestId('details-image')).toBeNull();
  const [p] = players;
  expect(p.play).toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('details-trailer'));
  expect(p.pause).toHaveBeenCalled();
  expect(screen.getByTestId('play-icon')).toBeTruthy();
  p.play.mockClear();
  await fireEvent.press(screen.getByTestId('details-trailer'));
  expect(p.play).toHaveBeenCalled();
  expect(screen.queryByTestId('play-icon')).toBeNull();
});

test('the image shows when there is no trailer for the platform', async () => {
  games.push(game({ appid: 12, name: 'No trailer', headerImage: 'https://img/h.jpg', trailer: { thumbnail: 't' } as never }));
  try {
    await renderView(12);
    expect(await screen.findByText('No trailer')).toBeTruthy();
    expect(screen.getByTestId('details-image')).toBeTruthy();
    expect(screen.queryByTestId('video-view')).toBeNull();
  } finally {
    games.pop();
  }
});

test('the trailer does not play when active is false', async () => {
  await renderView(10, { active: false });
  expect(await screen.findByText('Released')).toBeTruthy();
  expect(players[0].play).not.toHaveBeenCalled();
});

test('buttons show icons only', async () => {
  mockAppid = '10';
  await renderDetails();
  expect(await screen.findByLabelText(copy.addToCart)).toBeTruthy();
  expect(screen.getByLabelText(copy.save)).toBeTruthy();
  expect(screen.getByLabelText(copy.share)).toBeTruthy();
  expect(screen.getByLabelText(copy.openInSteam)).toBeTruthy();
  for (const text of [copy.addToCart, copy.save, copy.saved, copy.share, copy.comments, copy.openInSteam]) {
    expect(screen.queryByText(text)).toBeNull();
  }
  expect(screen.getAllByText('0').length).toBeGreaterThan(0);
});

test('the button row spreads six tiles on one line without a fixed gap', async () => {
  mockAppid = '10';
  await renderDetails();
  const row = StyleSheet.flatten((await screen.findByTestId('details-actions')).props.style);
  expect(row.flexDirection).toBe('row');
  expect(row.justifyContent).toBe('space-between');
  expect(row.flexWrap).toBeUndefined();
  expect(row.gap).toBeUndefined();
});

test('a rejected openURL from Open in Steam does not throw', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no handler'));
  mockAppid = '10';
  await renderDetails();
  await fireEvent.press(await screen.findByLabelText(copy.openInSteam));
  await Promise.resolve();
  expect(open).toHaveBeenCalled();
  open.mockRestore();
});

test('open in steam opens the store page', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  mockAppid = '10';
  await renderDetails();
  await fireEvent.press(await screen.findByLabelText(copy.openInSteam));
  expect(open).toHaveBeenCalledWith('https://store.steampowered.com/app/10');
  open.mockRestore();
});

test('a saved game missing from the catalog shows its saved image, name, the note and View on Steam, with no price or cart button', async () => {
  await renderView(50, { extra: <SaveOnMount saved={gone} /> });
  expect(await screen.findByText('Gone Game')).toBeTruthy();
  expect(screen.getByText(copy.notInCatalog)).toBeTruthy();
  expect(screen.getByTestId('details-image')).toBeTruthy();
  expect(screen.getByLabelText(copy.openInSteam)).toBeTruthy();
  expect(screen.queryByLabelText(copy.addToCart)).toBeNull();
  expect(screen.queryByTestId('video-view')).toBeNull();
});

test('View on Steam opens the store page', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await renderView(50, { extra: <SaveOnMount saved={gone} /> });
  await fireEvent.press(await screen.findByLabelText(copy.openInSteam));
  expect(open).toHaveBeenCalledWith('https://store.steampowered.com/app/50');
  open.mockRestore();
});

test('a saved game missing from the catalog with no saved image shows the name and View on Steam without an image', async () => {
  await renderView(51, { extra: <SaveOnMount saved={goneNoImage} /> });
  expect(await screen.findByText('Gone Bare')).toBeTruthy();
  expect(screen.getByLabelText(copy.openInSteam)).toBeTruthy();
  expect(screen.queryByTestId('details-image')).toBeNull();
});

describe('a game outside the catalog', () => {
  const live = (over: Record<string, unknown> = {}, price: { formatted: string } | null = { formatted: '$9.99' }): LiveOutcome => ({
    kind: 'ok',
    game: { ...game({ appid: 50, name: 'Live Game', genres: ['Indie'] }), tags: ['Co-op'], ...over },
    price: price && { initial: 999, final: 999, discountPercent: 0, ...price }, currency: 'USD',
  } as LiveOutcome);

  test('opens its full page with what Steam says', async () => {
    liveMock.mockResolvedValue(live());
    await renderView(50);
    expect(await screen.findByText('Live Game')).toBeTruthy();
    expect(screen.getByText('$9.99')).toBeTruthy();
    expect(screen.getByTestId('details-trailer')).toBeTruthy();
    for (const label of [copy.addToCart, copy.save, copy.like, copy.comments, copy.share, copy.openInSteam]) expect(screen.getByLabelText(label)).toBeTruthy();
    expect(screen.queryByText(copy.notInCatalog)).toBeNull();
    expect(liveMock).toHaveBeenCalledWith(50, 'us', 'english');
  });

  test('without a trailer shows its picture', async () => {
    liveMock.mockResolvedValue(live({ trailer: null, headerImage: 'https://img/live.jpg' }));
    await renderView(50);
    expect(await screen.findByText('Live Game')).toBeTruthy();
    expect(screen.getByTestId('details-image')).toBeTruthy();
  });

  test('not sold in the region: says so and has no cart button', async () => {
    liveMock.mockResolvedValue(live({ isFree: false, comingSoon: false }, null));
    await renderView(50);
    expect(await screen.findByText(copy.notInRegion)).toBeTruthy();
    expect(screen.queryByLabelText(copy.addToCart)).toBeNull();
    expect(screen.getByLabelText(copy.save)).toBeTruthy();
  });

  test('an adult game only says it is not available', async () => {
    liveMock.mockResolvedValue({ kind: 'adult' });
    await renderView(50);
    expect(await screen.findByText(copy.notAvailable)).toBeTruthy();
    expect(screen.queryByLabelText(copy.openInSteam)).toBeNull();
    expect(screen.queryByText(copy.retry)).toBeNull();
  });

  test('when Steam fails offers another try and the store page', async () => {
    liveMock.mockResolvedValueOnce({ kind: 'failed' }).mockResolvedValue(live());
    await renderView(50);
    expect(await screen.findByText(copy.notAvailable)).toBeTruthy();
    expect(screen.getByLabelText(copy.openInSteam)).toBeTruthy();
    await fireEvent.press(screen.getByText(copy.retry));
    expect(await screen.findByText('Live Game')).toBeTruthy();
  });

  test('a saved one opens the same page, which stays open when it is unsaved', async () => {
    liveMock.mockResolvedValue(live());
    await renderView(50, { extra: <SaveOnMount saved={gone} /> });
    expect(await screen.findByText('$9.99')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(copy.saved));
    expect(screen.getByText('Live Game')).toBeTruthy();
    expect(screen.getByLabelText(copy.save)).toBeTruthy();
  });

  test('a saved one shows what is stored while Steam answers', async () => {
    liveMock.mockReturnValue(new Promise(() => {}));
    await renderView(50, { extra: <SaveOnMount saved={gone} /> });
    expect(await screen.findByText('Gone Game')).toBeTruthy();
  });

  test('an address that is not a game asks Steam nothing', async () => {
    await renderView(Number('abc'));
    expect(await screen.findByText(copy.notFound)).toBeTruthy();
    expect(liveMock).not.toHaveBeenCalled();
  });
});

test('a game outside the catalog can be unsaved, restored with its folders by Undo, and saved again', async () => {
  await renderView(50, { extra: <SaveInInterested saved={gone} /> });
  await fireEvent.press(await screen.findByLabelText(copy.saved));
  expect(screen.getByText('Gone Game')).toBeTruthy();
  expect(screen.getByLabelText(copy.save)).toBeTruthy();
  expect(api.isSaved(50)).toBe(false);
  expect(screen.getByText(copy.removedFromSaved)).toBeTruthy();

  await fireEvent.press(screen.getByText(copy.undo));
  expect(api.isSaved(50)).toBe(true);
  expect(api.state.games['50'].folders).toEqual(['interested']);
  expect(screen.getByLabelText(copy.saved)).toBeTruthy();

  await fireEvent.press(screen.getByLabelText(copy.saved));
  await fireEvent.press(screen.getByLabelText(copy.save));
  expect(api.isSaved(50)).toBe(true);
  expect(api.state.games['50'].name).toBe('Gone Game');
  expect(api.state.games['50'].headerImage).toBe('https://img/gone.jpg');
  expect(screen.getByLabelText(copy.saved)).toBeTruthy();
});

test('a manual pause is forgotten when the page stops being active', async () => {
  const fetchFn = fakeFetch({ '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games }, '/prices/us.json': pricesUs });
  const tree = (active: boolean) => (
    <MuteProvider>
      <CatalogDataProvider region="us" deps={{ fetchFn, store: memoryStore() }}>
        <GameDetailsView appid={10} active={active} focused />
      </CatalogDataProvider>
    </MuteProvider>
  );
  const view = await render(tree(true));
  await fireEvent.press(await screen.findByTestId('details-trailer'));
  expect(screen.getByTestId('play-icon')).toBeTruthy();
  await view.rerender(tree(false));
  await view.rerender(tree(true));
  expect(screen.queryByTestId('play-icon')).toBeNull();
  expect(players[0].playing).toBe(true);
});

test('the volume button only shows while paused and toggles the sound without resuming', async () => {
  mockAppid = '10';
  await renderDetails();
  await screen.findByTestId('details-trailer');
  expect(screen.queryByTestId('paused-mute')).toBeNull();
  expect(screen.queryByLabelText(copy.soundOn)).toBeNull();
  await fireEvent.press(screen.getByTestId('details-trailer'));
  expect(players.every((p) => p.muted === false)).toBe(true);
  await fireEvent.press(screen.getByLabelText(copy.soundOn));
  expect(screen.getByLabelText(copy.soundOff)).toBeTruthy();
  expect(players.every((p) => p.muted === true)).toBe(true);
  expect(screen.getByTestId('play-icon')).toBeTruthy();
  expect(players[0].playing).toBe(false);
});

test('the details page has the timeline and no full screen button', async () => {
  mockAppid = '10';
  await renderDetails();
  expect(await screen.findByText('Released')).toBeTruthy();
  expect(screen.getByTestId('timeline')).toBeTruthy();
  expect(screen.queryByLabelText(copy.fullScreen)).toBeNull();
});

test('holding the trailer opens the menu with full screen and does not pause', async () => {
  mockAppid = '10';
  await renderDetails();
  await screen.findByTestId('details-trailer');
  await fireEvent(screen.getByTestId('details-trailer'), 'longPress');
  expect(screen.getByText(copy.speed)).toBeTruthy();
  expect(screen.queryByTestId('play-icon')).toBeNull();
  const dismissed = modalDismisser();
  await fireEvent.press(screen.getByLabelText(copy.fullScreen));
  const { videoViews } = expoVideo as unknown as typeof import('../__mocks__/expo-video');
  expect(videoViews[0].enterFullscreen).not.toHaveBeenCalled();
  await dismissed();
  expect(videoViews[0].enterFullscreen).toHaveBeenCalledTimes(1);
});

test('the details page shows the heart with its count and Share next to Save', async () => {
  mockAppid = '10';
  await renderDetails();
  expect(await screen.findByLabelText(copy.like)).toBeTruthy();
  expect(screen.getAllByText('0').length).toBeGreaterThan(0);
  expect(screen.getByLabelText(copy.share)).toBeTruthy();
  expect(screen.getByLabelText(copy.save)).toBeTruthy();
});

test('a saved game that left the catalog still shows Share, with no heart', async () => {
  const open = jest.fn();
  const fetchFn = fakeFetch({ '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games }, '/prices/us.json': pricesUs });
  await render(
    <ShareSheetContext.Provider value={{ open, close: () => {}, target: null }}>
      <MuteProvider>
        <CatalogDataProvider region="us" deps={{ fetchFn, store: memoryStore() }}>
          <SaveOnMount saved={gone} />
          <GameDetailsView appid={50} active focused />
        </CatalogDataProvider>
      </MuteProvider>
    </ShareSheetContext.Provider>,
  );
  await fireEvent.press(await screen.findByLabelText(copy.share));
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ appid: 50, name: 'Gone Game' }));
  expect(screen.queryByLabelText(copy.like)).toBeNull();
});

test('the details page has the comments button with the count', async () => {
  mockAppid = '10';
  await renderDetails();
  expect(await screen.findByLabelText(copy.comments)).toBeTruthy();
  expect(screen.getAllByText('0')).toHaveLength(2);
});

test('a saved game that left the catalog opens comments as off catalog, with no number', async () => {
  const open = jest.spyOn(fakeComments, 'open');
  try {
    await renderView(50, { extra: <SaveOnMount saved={gone} /> });
    await fireEvent.press(await screen.findByLabelText(copy.comments));
    expect(screen.queryByText(/\d/)).toBeNull();
    expect(open).toHaveBeenCalledWith({ appid: 50, name: 'Gone Game', offCatalog: true });
  } finally {
    open.mockRestore();
  }
});

describe('steam content', () => {
  test('shows the description, screenshots and studio line once loaded', async () => {
    storeMock.mockResolvedValue(store({
      description: 'A deep dungeon crawler.',
      screenshots: [{ thumb: 'https://img/t1.jpg', full: 'https://img/f1.jpg' }, { thumb: 'https://img/t2.jpg', full: 'https://img/f2.jpg' }],
      developers: ['A'], publishers: ['B'],
    }));
    await renderView(10);
    expect(await screen.findByText('A deep dungeon crawler.')).toBeTruthy();
    expect(screen.getAllByTestId('details-shot')).toHaveLength(2);
    expect(screen.getByText('Developer: A · Publisher: B')).toBeTruthy();
    expect(screen.queryByTestId('details-skeleton')).toBeNull();
  });

  test('omits the missing part of the studio line', async () => {
    storeMock.mockResolvedValue(store({ description: 'x', publishers: ['B'] }));
    await renderView(10);
    expect(await screen.findByText('Publisher: B')).toBeTruthy();
    expect(screen.queryByText(/Developer/)).toBeNull();
  });

  test('shows placeholders while loading', async () => {
    storeMock.mockImplementation(() => new Promise(() => {}));
    await renderView(10);
    await screen.findByText('Released');
    expect(screen.getAllByTestId('details-skeleton').length).toBeGreaterThan(0);
  });

  test('shows nothing extra when steam fails', async () => {
    storeMock.mockResolvedValue(null);
    await renderView(10);
    await screen.findByText('Released');
    await act(async () => {});
    expect(screen.queryByTestId('details-skeleton')).toBeNull();
    expect(screen.queryByTestId('details-shot')).toBeNull();
    expect(screen.queryByText(/Developer|Publisher/)).toBeNull();
  });

  test("uses steam's price when the catalog has none", async () => {
    storeMock.mockResolvedValue(store({ price: { initial: 1999, final: 1999, discountPercent: 0, formatted: '€19.99' }, currency: 'EUR' }));
    await renderView(13);
    expect(await screen.findByText(/^19,99\s€$/)).toBeTruthy();
    expect(screen.queryByText('Not available in your region')).toBeNull();
  });

  test('a paid game with no price anywhere says it is not available in the region', async () => {
    await renderView(13);
    expect(await screen.findByText('Not available in your region')).toBeTruthy();
  });

  test('a paid game with no catalog price shows no note while steam loads, then steam\'s price', async () => {
    let resolve!: (d: StoreDetails) => void;
    storeMock.mockImplementation(() => new Promise((r) => { resolve = r; }));
    await renderView(13);
    await screen.findByText('Unpriced');
    expect(screen.queryByText('Not available in your region')).toBeNull();
    expect(screen.queryByText(/^19,99\s€$/)).toBeNull();
    await act(async () => { resolve(store({ price: { initial: 1999, final: 1999, discountPercent: 0, formatted: '€19.99' }, currency: 'EUR' })); });
    expect(await screen.findByText(/^19,99\s€$/)).toBeTruthy();
  });

  test('the note shows once steam has failed', async () => {
    let resolve!: (d: null) => void;
    storeMock.mockImplementation(() => new Promise((r) => { resolve = r; }));
    await renderView(13);
    await screen.findByText('Unpriced');
    expect(screen.queryByText('Not available in your region')).toBeNull();
    await act(async () => { resolve(null); });
    expect(await screen.findByText('Not available in your region')).toBeTruthy();
  });
});

describe('Steam Deck and hidden gems', () => {
  test('a rated game shows its Deck rating, and a gem says so', async () => {
    await renderView(10);
    expect(await screen.findByText('Steam Deck: Verified')).toBeTruthy();
    expect(screen.getByText('Hidden gem')).toBeTruthy();
  });
  test('a game Steam has not rated shows neither', async () => {
    await renderView(13);
    await screen.findByText('Unpriced');
    expect(screen.queryByText(/Steam Deck/)).toBeNull();
    expect(screen.queryByText('Hidden gem')).toBeNull();
  });
  test.each([[1, 'Steam Deck: Unsupported'], [2, 'Steam Deck: Playable']] as const)('rating %s of a game outside the catalog', async (deck, text) => {
    liveMock.mockResolvedValue({ kind: 'ok', game: { ...game({ appid: 60, name: 'Live Deck' }), deck, tags: [] }, price: null, currency: 'USD' } as LiveOutcome);
    await renderView(60);
    expect(await screen.findByText(text)).toBeTruthy();
  });
});

test('an upcoming game offers the Steam wishlist, with its text, instead of the cart', async () => {
  await renderView(11);
  expect(await screen.findByText(copy.wishlist)).toBeTruthy();
  expect(screen.queryByRole('button', { name: copy.addToCart })).toBeNull();
});
test('a released game keeps the cart and has no wishlist button', async () => {
  await renderView(10);
  expect(await screen.findByRole('button', { name: copy.addToCart })).toBeTruthy();
  expect(screen.queryByText(copy.wishlist)).toBeNull();
});

test('a label Steam repeats shows once, and an untranslated code does not show', async () => {
  liveMock.mockResolvedValue({ kind: 'ok', game: { ...game({ appid: 61, name: 'Live Labels', categories: ['Pad', 'Pad', '#category_code', 'Co-op'] }), tags: [] }, price: null, currency: 'USD' } as LiveOutcome);
  await renderView(61);
  await screen.findByText('Co-op');
  expect(screen.getAllByText('Pad')).toHaveLength(1);
  expect(screen.queryByText('#category_code')).toBeNull();
});
