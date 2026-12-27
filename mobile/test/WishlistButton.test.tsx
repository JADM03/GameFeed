import { fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { GameOverlay } from '../src/components/GameOverlay';
import { WishlistButton } from '../src/components/WishlistButton';
import { useProfile } from '../src/feed/ProfileProvider';
import { en as copy } from '../src/i18n/strings';
import { game, renderWithSettings as render } from './helpers';

let weights: Record<string, number> = {};
function Probe() { weights = useProfile().profile.weights; return null; }

let open: jest.SpyInstance;
beforeEach(() => { open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined); });
afterEach(() => open.mockRestore());

test('opens the Steam page, and counts as interest once however often it is pressed', async () => {
  await render(<><Probe /><WishlistButton game={game({ appid: 31, genres: ['RPG'], comingSoon: true })} /></>);
  const button = screen.getByRole('button', { name: copy.wishlist });
  await fireEvent.press(button);
  await fireEvent.press(button);
  expect(open).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenCalledWith('https://store.steampowered.com/app/31/');
  expect(weights).toEqual({ RPG: 3 });
});

test('in the feed it stands in for the cart only while the game is not out', async () => {
  const view = await render(<GameOverlay game={game({ appid: 32, comingSoon: true })} currency="USD" onInfo={jest.fn()} />);
  expect(screen.getByRole('button', { name: copy.wishlist })).toBeTruthy();
  expect(screen.queryByRole('button', { name: copy.addToCart })).toBeNull();
  await view.unmount();
  await render(<GameOverlay game={game({ appid: 32 })} currency="USD" onInfo={jest.fn()} />);
  expect(screen.queryByRole('button', { name: copy.wishlist })).toBeNull();
  expect(screen.getByRole('button', { name: copy.addToCart })).toBeTruthy();
});
