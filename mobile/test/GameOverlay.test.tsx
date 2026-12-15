import { fireEvent, screen } from '@testing-library/react-native';
import { renderWithSettings as render } from './helpers';
import { GameOverlay } from '../src/components/GameOverlay';
import { game } from './helpers';

const g = game({ appid: 10, name: 'Hollow Test', genres: ['Action', 'Indie'], releaseDateRaw: '3 Mar, 2026' });

test('discounted game shows final price, struck initial and badge', async () => {
  await render(<GameOverlay game={g} price={{ initial: 2000, final: 1000, discountPercent: 50, formatted: '$10.00' }} currency="USD" muted onToggleMute={jest.fn()} onInfo={jest.fn()} />);
  expect(screen.getByText('Hollow Test')).toBeTruthy();
  expect(screen.getByText('$10.00')).toBeTruthy();
  expect(screen.getByText('$20.00')).toBeTruthy();
  expect(screen.getByText('-50%')).toBeTruthy();
  expect(screen.getByText('3 Mar, 2026')).toBeTruthy();
});
test('full price shows no struck price and no badge', async () => {
  await render(<GameOverlay game={g} price={{ initial: 2000, final: 2000, discountPercent: 0, formatted: '$20.00' }} currency="USD" muted onToggleMute={jest.fn()} onInfo={jest.fn()} />);
  expect(screen.getAllByText('$20.00')).toHaveLength(1);
  expect(screen.queryByText(/%/)).toBeNull();
});
test('upcoming game shows release text and no price', async () => {
  await render(<GameOverlay game={{ ...g, comingSoon: true, releaseDateRaw: 'Q2 2027' }} currency="USD" muted onToggleMute={jest.fn()} onInfo={jest.fn()} />);
  expect(screen.getByText(/Coming soon/)).toBeTruthy();
  expect(screen.getByText(/Q2 2027/)).toBeTruthy();
  expect(screen.queryByText(/\$/)).toBeNull();
});
test('free game says Free to play; genres capped at 3', async () => {
  await render(<GameOverlay game={{ ...g, isFree: true, genres: ['A', 'B', 'C', 'D'] }} currency="USD" muted onToggleMute={jest.fn()} onInfo={jest.fn()} />);
  expect(screen.getByText('Free to play')).toBeTruthy();
  expect(screen.getByText('C')).toBeTruthy();
  expect(screen.queryByText('D')).toBeNull();
});
test('info button calls onInfo; sound icon follows muted', async () => {
  const onInfo = jest.fn();
  await render(<GameOverlay game={g} currency="USD" muted onToggleMute={jest.fn()} onInfo={onInfo} />);
  expect(screen.getByLabelText('Sound off')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Game details'));
  expect(onInfo).toHaveBeenCalledTimes(1);
  await screen.rerender(<GameOverlay game={g} currency="USD" muted={false} onToggleMute={jest.fn()} onInfo={onInfo} />);
  expect(screen.getByLabelText('Sound on')).toBeTruthy();
});
test('the sound icon is a button that calls onToggleMute', async () => {
  const onToggleMute = jest.fn();
  await render(<GameOverlay game={g} currency="USD" muted onToggleMute={onToggleMute} onInfo={jest.fn()} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Sound off' }));
  expect(onToggleMute).toHaveBeenCalledTimes(1);
});
test('the side buttons are Like, Comments, Save, Share, Mute, Info in that order', async () => {
  await render(<GameOverlay game={g} currency="USD" muted onToggleMute={jest.fn()} onInfo={jest.fn()} />);
  const labels = screen.getAllByRole('button').map((n) => n.props.accessibilityLabel ?? n.props['aria-label']);
  expect(labels).toEqual(['Like', 'Comments', 'Save', 'Share', 'Sound off', 'Game details']);
  expect(screen.queryByLabelText('Add to cart')).toBeNull();
});
test('with answers the rail starts with them, then heart, comments, Save, Share', async () => {
  const answers = { interested: false, onNotInterested: jest.fn(), onInterested: jest.fn() };
  await render(<GameOverlay game={g} currency="USD" muted onToggleMute={jest.fn()} onInfo={jest.fn()} onFullScreen={jest.fn()} answers={answers} />);
  const labels = screen.getAllByRole('button').map((n) => n.props.accessibilityLabel ?? n.props['aria-label']);
  expect(labels.slice(0, 6)).toEqual(['Not interested', 'Interested', 'Like', 'Comments', 'Save', 'Share']);
  expect(labels.slice(-1)).toEqual(['Game details']);
});
