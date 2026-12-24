import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';
import type { PriceEntry } from '@shared/catalog';
import { StoreGameItem } from '../src/components/StoreGameItem';
import type { StoreStub } from '../src/feed/entry';
import { ViewTracker } from '../src/feed/viewTracker';
import { fetchLiveGame, type LiveOutcome } from '../src/steam/storeApi';
import { en as copy } from '../src/i18n/strings';
import { fakeComments, game, prices as priceMap, renderWithSettings as render } from './helpers';
import * as expoVideo from 'expo-video';

jest.mock('../src/steam/storeApi', () => ({ ...jest.requireActual('../src/steam/storeApi'), fetchLiveGame: jest.fn() }));
const fetchLive = fetchLiveGame as jest.MockedFunction<typeof fetchLiveGame>;
const { players, resetPlayers } = expoVideo as unknown as typeof import('../__mocks__/expo-video');

const prices = priceMap({});
const stub: StoreStub = { kind: 'store', appid: 777, name: 'Store Game', headerImage: 'h777', tags: ['Co-op'] };
const price: PriceEntry = { initial: 1999, final: 999, discountPercent: 50, formatted: '$9.99' };
type OkGame = Extract<LiveOutcome, { kind: 'ok' }>['game'];
const live = (over: Partial<OkGame> = {}, p: PriceEntry | null = price): LiveOutcome => ({
  kind: 'ok',
  game: { ...game({ appid: 777, name: 'Store Game', genres: ['Indie'] }), tags: ['Co-op'], ...over } as OkGame,
  price: p, currency: 'USD',
});
const tapped: StoreStub = { ...stub, tapped: true };

function makeProps() {
  const tracker = new ViewTracker();
  return {
    stub, prices, height: 800, active: true, near: true, muted: true, paused: false, userPaused: false,
    onToggleMute: jest.fn(), onTogglePause: jest.fn(), onInfo: jest.fn(), onResolved: jest.fn(), onDrop: jest.fn(), tracker, platform: 'native' as const,
  };
}
const coverCount = (uri: string) => JSON.stringify(screen.toJSON()).split(`"uri":"${uri}"`).length - 1;
beforeEach(() => { resetPlayers(); fetchLive.mockReset(); });

test('fetches details only when active or near', async () => {
  fetchLive.mockResolvedValue(live());
  const props = makeProps();
  await render(<StoreGameItem {...props} active={false} near={false} />);
  expect(fetchLive).not.toHaveBeenCalled();
  await screen.rerender(<StoreGameItem {...props} active={false} near />);
  expect(fetchLive).toHaveBeenCalledTimes(1);
  expect(fetchLive.mock.calls[0].slice(0, 3)).toEqual([777, 'us', 'english']);
});

test('plays the trailer with the live price', async () => {
  fetchLive.mockResolvedValue(live());
  const props = makeProps();
  await render(<StoreGameItem {...props} />);
  expect(await screen.findByText('$9.99')).toBeTruthy();
  expect(screen.getByText('Store Game')).toBeTruthy();
  expect(players.length).toBeGreaterThan(0);
  expect(props.onResolved).toHaveBeenCalledWith(777, ['Indie']);
});

test('shows the no-trailer page with View on Steam', async () => {
  fetchLive.mockResolvedValue(live({ trailer: null }));
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await render(<StoreGameItem {...makeProps()} />);
  expect(await screen.findByText('$9.99')).toBeTruthy();
  expect(screen.getByText('Store Game')).toBeTruthy();
  expect(players).toHaveLength(0);
  await fireEvent.press(screen.getByRole('button', { name: 'View on Steam' }));
  expect(open).toHaveBeenCalledWith('https://store.steampowered.com/app/777');
  open.mockRestore();
});

test('a game that is not sold in the region says so and still links to Steam (the tapped game)', async () => {
  fetchLive.mockResolvedValue(live({}, null));
  const props = { ...makeProps(), stub: tapped };
  await render(<StoreGameItem {...props} />);
  expect(await screen.findByText('Not available in your region')).toBeTruthy();
  expect(screen.getByText('Store Game')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'View on Steam' })).toBeTruthy();
  expect(props.onDrop).not.toHaveBeenCalled();
});

test('a failed fetch shows the page as not available (the tapped game)', async () => {
  fetchLive.mockResolvedValue({ kind: 'failed' });
  const props = { ...makeProps(), stub: tapped };
  await render(<StoreGameItem {...props} />);
  expect(await screen.findByText('Not available')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'View on Steam' })).toBeTruthy();
  expect(props.onDrop).not.toHaveBeenCalled();
});

test('a failed or unavailable game that was not tapped is dropped silently', async () => {
  fetchLive.mockResolvedValue({ kind: 'failed' });
  const failed = makeProps();
  const view = await render(<StoreGameItem {...failed} />);
  await waitFor(() => expect(failed.onDrop).toHaveBeenCalledWith(777));
  // Seen only when the list keeps it because it was already passed: a notice instead of a black page.
  expect(screen.getByText('Not available')).toBeTruthy();
  expect(screen.queryByText('Store Game')).toBeNull();
  expect(screen.queryByRole('button', { name: 'View on Steam' })).toBeNull();
  await view.unmount();
  fetchLive.mockResolvedValue(live({}, null));
  const away = makeProps();
  await render(<StoreGameItem {...away} />);
  await waitFor(() => expect(away.onDrop).toHaveBeenCalledWith(777));
  expect(screen.queryByText('Not available in your region')).toBeNull();
});

test('an adult game is dropped and its name and cover never show, even when tapped', async () => {
  fetchLive.mockResolvedValue({ kind: 'adult' });
  const props = { ...makeProps(), stub: tapped };
  await render(<StoreGameItem {...props} />);
  await waitFor(() => expect(props.onDrop).toHaveBeenCalledWith(777));
  expect(screen.queryByText('Store Game')).toBeNull();
  expect(screen.queryByRole('button', { name: 'View on Steam' })).toBeNull();
  expect(coverCount('h777')).toBe(0);
});

test('the page uses the cover of the loaded details', async () => {
  fetchLive.mockResolvedValue(live({ trailer: null, headerImage: 'big777' }));
  await render(<StoreGameItem {...makeProps()} />);
  await screen.findByText('$9.99');
  expect(coverCount('big777')).toBeGreaterThan(0);
  expect(coverCount('h777')).toBe(0);
});

test('a store game can be saved and added to the cart', async () => {
  fetchLive.mockResolvedValue(live({ trailer: null }));
  await render(<StoreGameItem {...makeProps()} />);
  await screen.findByText('$9.99');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await act(async () => {});
  expect(screen.getByRole('button', { name: 'Saved' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Add to cart' }));
  expect(screen.getByRole('button', { name: 'In cart' })).toBeTruthy();
  // Pressing it again only says it is already there.
  expect(screen.queryByText(copy.alreadyInCart)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'In cart' }));
  expect(screen.getByText(copy.alreadyInCart)).toBeTruthy();
});

test('the info button of a store game with a trailer opens its Steam page', async () => {
  fetchLive.mockResolvedValue(live({ trailer: { hls: 'h', mp4: 'm', thumbnail: 't' } }));
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  const props = makeProps();
  await render(<StoreGameItem {...props} />);
  await screen.findByText('$9.99');
  await fireEvent.press(screen.getByRole('button', { name: 'Game details' }));
  expect(open).toHaveBeenCalledWith('https://store.steampowered.com/app/777');
  expect(props.onInfo).not.toHaveBeenCalled();
  open.mockRestore();
});

test('the no-trailer page offers Not interested for the resolved game', async () => {
  fetchLive.mockResolvedValue(live({ trailer: null }));
  const onNotInterested = jest.fn();
  await render(<StoreGameItem {...makeProps()} onNotInterested={onNotInterested} />);
  await screen.findByText('$9.99');
  await fireEvent.press(screen.getByRole('button', { name: 'Not interested' }));
  expect(onNotInterested).toHaveBeenCalledWith(expect.objectContaining({ appid: 777, name: 'Store Game' }));
});

test('the no-trailer page shows heart, Save and Share', async () => {
  fetchLive.mockResolvedValue(live({ trailer: null }));
  await render(<StoreGameItem {...makeProps()} />);
  expect(await screen.findByText('$9.99')).toBeTruthy();
  expect(screen.getByLabelText('Like')).toBeTruthy();
  expect(screen.getByLabelText('Comments')).toBeTruthy();
  expect(screen.getByLabelText('Save')).toBeTruthy();
  expect(screen.getByLabelText('Share')).toBeTruthy();
});

test('the comments button opens the sheet for the store game as off catalog', async () => {
  const open = jest.spyOn(fakeComments, 'open');
  try {
    fetchLive.mockResolvedValue(live({ trailer: null }));
    await render(<StoreGameItem {...makeProps()} />);
    await fireEvent.press(await screen.findByLabelText('Comments'));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ appid: 777, name: 'Store Game', genres: ['Indie'], offCatalog: true }));
  } finally {
    open.mockRestore();
  }
});

test('a game not sold in the region keeps Share but has no heart', async () => {
  fetchLive.mockResolvedValue(live({}, null));
  await render(<StoreGameItem {...makeProps()} stub={tapped} />);
  expect(await screen.findByLabelText('Share')).toBeTruthy();
  expect(screen.queryByLabelText('Like')).toBeNull();
  expect(screen.queryByLabelText('Comments')).toBeNull();
});

test('shows no not-in-region note while the live result loads', async () => {
  fetchLive.mockImplementation(() => new Promise(() => {}));
  await render(<StoreGameItem {...makeProps()} />);
  expect(screen.queryByText('Not available in your region')).toBeNull();
});

test('an upcoming store game offers the wishlist instead of the cart', async () => {
  fetchLive.mockResolvedValue(live({ trailer: null, comingSoon: true }, null));
  await render(<StoreGameItem {...makeProps()} />);
  expect(await screen.findByRole('button', { name: copy.wishlist })).toBeTruthy();
  expect(screen.queryByRole('button', { name: copy.addToCart })).toBeNull();
});
