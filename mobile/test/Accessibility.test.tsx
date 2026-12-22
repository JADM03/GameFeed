import { fireEvent, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import * as expoVideo from 'expo-video';
import { ActionMenu } from '../src/components/ActionMenu';
import { FeedView } from '../src/components/FeedView';
import { GameDetailsView } from '../src/components/GameDetailsView';
import { SettingsSelect } from '../src/components/SettingsSelect';
import { TrailerItem } from '../src/components/TrailerItem';
import { CatalogDataProvider } from '../src/data/CatalogDataProvider';
import { MuteProvider } from '../src/feed/MuteProvider';
import { ViewTracker } from '../src/feed/viewTracker';
import { en as copy } from '../src/i18n/strings';
import { catalog, prices } from './fixtures';
import { unreachableButtons } from './a11y';
import { fakeFetch, memoryStore, renderWithSettings as render } from './helpers';

jest.mock('../src/steam/storeApi', () => ({ ...jest.requireActual('../src/steam/storeApi'), fetchStoreDetails: jest.fn(async () => null) }));
jest.mock('expo-router', () => ({ useIsFocused: () => true, useRouter: () => ({ push: jest.fn() }) }));
const { resetPlayers } = expoVideo as unknown as typeof import('../__mocks__/expo-video');
beforeEach(() => { resetPlayers(); });
afterEach(() => { Platform.OS = 'ios'; });

const game = catalog[0];
const itemProps = () => ({
  game, prices, height: 800, mounted: true, active: true, muted: true, paused: false, userPaused: false,
  onToggleMute: jest.fn(), onTogglePause: jest.fn(), onInfo: jest.fn(), onNotInterested: jest.fn(), discover: true, tracker: new ViewTracker(), platform: 'native' as const,
});
const trailer = () => screen.getByRole('button', { name: copy.trailerOf(game.name) });
const act = (name: string) => fireEvent(trailer(), 'accessibilityAction', { nativeEvent: { actionName: name } });

describe('feed page', () => {
  test('every button can be reached, also while paused', async () => {
    await render(<TrailerItem {...itemProps()} userPaused paused />);
    expect(screen.getByLabelText(copy.soundOff)).toBeTruthy();
    expect(unreachableButtons()).toEqual([]);
  });

  test('activating the trailer pauses it; speed is an action', async () => {
    const props = itemProps();
    await render(<TrailerItem {...props} />);
    await fireEvent(trailer(), 'accessibilityTap');
    expect(props.onTogglePause).toHaveBeenCalledTimes(1);
    expect(trailer().props.accessibilityActions).toEqual([{ name: 'speed', label: copy.speed }, { name: 'fullscreen', label: copy.fullScreen }]);
    await act('speed');
    expect(screen.getByLabelText(copy.normalSpeed)).toBeTruthy();
  });

  test('on Android the activation arrives as an action', async () => {
    Platform.OS = 'android';
    const props = itemProps();
    await render(<TrailerItem {...props} />);
    await act('activate');
    expect(props.onTogglePause).toHaveBeenCalledTimes(1);
  });

  test('its touches go through to the trailer', async () => {
    await render(<TrailerItem {...itemProps()} />);
    expect(trailer()).toHaveStyle({ pointerEvents: 'none' });
  });

  test('a trailer that cannot play has no speed or full screen', async () => {
    await render(<TrailerItem {...itemProps()} mounted={false} />);
    expect(trailer().props.accessibilityActions).toEqual([]);
  });

  test('only the page on screen is read', async () => {
    const data = { catalog: { version: 1 as const, generatedAt: '2026-12-10T00:00:00Z', games: catalog }, prices, region: 'us' as const, fromCache: false };
    await render(<MuteProvider><FeedView data={data} filter={{ kind: 'all' }} focused emptyMessage="empty" /></MuteProvider>);
    await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
    expect(screen.getAllByTestId('trailer-item', { includeHiddenElements: true }).length).toBeGreaterThan(1);
    expect(screen.getAllByTestId('trailer-item')).toHaveLength(1);
  });
});

test('game page: every button can be reached and the trailer can be paused', async () => {
  const fetchFn = fakeFetch({ '/catalog.json': { version: 1, generatedAt: '2026-12-10T00:00:00Z', games: catalog }, '/prices/us.json': prices });
  await render(<MuteProvider><CatalogDataProvider region="us" deps={{ fetchFn, store: memoryStore() }}><GameDetailsView appid={game.appid} active focused /></CatalogDataProvider></MuteProvider>);
  await screen.findByTestId('details-trailer');
  await fireEvent(trailer(), 'accessibilityTap');
  expect(screen.getByTestId('paused-mute')).toBeTruthy();
  expect(unreachableButtons()).toEqual([]);
  await act('speed');
  expect(screen.getByLabelText(copy.normalSpeed)).toBeTruthy();
});

test('menu: every option can be reached and the escape gesture closes it', async () => {
  const onClose = jest.fn();
  await render(<ActionMenu menu={{ title: 'Menu', actions: [{ label: 'One', onPress: jest.fn() }] }} onClose={onClose} />);
  expect(unreachableButtons()).toEqual([]);
  await fireEvent(screen.getByText('Menu'), 'accessibilityEscape');
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('selector: tells its value, every option can be reached and the escape gesture closes it', async () => {
  await render(<SettingsSelect label="Region" value="es" options={[{ value: 'es', label: 'Spain' }, { value: 'us', label: 'United States' }]} onChange={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'Region' }).props.accessibilityValue).toMatchObject({ text: 'Spain' });
  await fireEvent.press(screen.getByLabelText('Region'));
  expect(unreachableButtons()).toEqual([]);
  await fireEvent(screen.getByLabelText('United States'), 'accessibilityEscape');
  expect(screen.queryByLabelText('United States')).toBeNull();
});
