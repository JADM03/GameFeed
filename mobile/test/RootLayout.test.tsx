import NetInfo from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createFileStore } from '../src/data/fileStore';
import { __reset } from '../__mocks__/expo-file-system';
import * as SplashScreen from 'expo-splash-screen';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import Index from '../app/index';
import RootLayout from '../app/_layout';
import { catalog, game, pricesUs } from './helpers';

jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: jest.fn(async () => true),
  hideAsync: jest.fn(async () => {}),
}));
jest.mock('../src/firebase/config', () => ({ ...jest.requireActual('../src/firebase/config'), isFirebaseConfigured: false }));

type State = { isConnected: boolean | null; isInternetReachable: boolean | null };
const ON: State = { isConnected: true, isInternetReachable: true };
const OFF: State = { isConnected: false, isInternetReachable: false };
const addEventListener = NetInfo.addEventListener as unknown as jest.Mock;
const hideAsync = SplashScreen.hideAsync as jest.Mock;
let emit: (s: State) => void;
const realFetch = globalThis.fetch;

function network(initial: State) {
  addEventListener.mockImplementation((cb: (s: State) => void) => { emit = cb; cb(initial); return () => {}; });
}
function serve(ok: () => boolean) {
  globalThis.fetch = jest.fn(async (input: Parameters<typeof fetch>[0]) => {
    if (!ok()) throw new Error('offline');
    const url = String(input);
    const body = url.endsWith('/catalog.json') ? catalog : pricesUs;
    return { ok: true, status: 200, json: async () => body } as Response;
  }) as unknown as typeof fetch;
}
const mount = () => renderRouter({ _layout: RootLayout, index: Index }, { initialUrl: '/' });

beforeEach(async () => {
  jest.useFakeTimers();
  hideAsync.mockClear();
  await AsyncStorage.clear();
  __reset();
});
afterEach(() => { jest.useRealTimers(); globalThis.fetch = realFetch; });

test('starting offline with a cached catalog shows the overlay, not the feed', async () => {
  const store = createFileStore();
  await store.setItem('catalog:v1', JSON.stringify({ ...catalog, games: [game({ appid: 77, name: 'Cached Quest', isFree: true })] }));
  await store.setItem('prices:v1:us', JSON.stringify(pricesUs));
  network(OFF);
  serve(() => false);
  await mount();
  expect(await screen.findByText('No connection')).toBeTruthy();
  // The feed stays mounted underneath but is hidden from accessibility while the overlay is up.
  const [list] = await screen.findAllByTestId('feed-list', { includeHiddenElements: true });
  await fireEvent(list, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  expect(screen.queryByTestId('feed-list')).toBeNull();
  expect(screen.queryByText('Cached Quest')).toBeNull();
  expect(screen.getAllByText('Cached Quest', { includeHiddenElements: true }).length).toBeGreaterThan(0);
  await act(async () => emit(ON));
  expect(screen.queryByText('No connection')).toBeNull();
  expect(screen.getAllByText('Cached Quest').length).toBeGreaterThan(0);
});

test('the catalog retries by itself when the network returns after an error', async () => {
  let up = false;
  network(ON);
  serve(() => up);
  await mount();
  expect(await screen.findByText('Could not load games')).toBeTruthy();
  await act(async () => emit(OFF));
  up = true;
  await act(async () => emit(ON));
  expect(await screen.findByText('No games available right now')).toBeTruthy();
});

test('the splash screen is hidden once settings are loaded and the catalog has answered, or after 5000 ms', async () => {
  let up = true;
  network(ON);
  serve(() => up);
  await mount();
  await screen.findByText('No games available right now');
  expect(hideAsync).toHaveBeenCalledTimes(1);
});

test('the splash screen is hidden after 5000 ms even if the catalog never answers', async () => {
  network(ON);
  globalThis.fetch = jest.fn(() => new Promise(() => {})) as unknown as typeof fetch;
  await mount();
  expect(hideAsync).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(4999); });
  expect(hideAsync).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(hideAsync).toHaveBeenCalledTimes(1);
});
