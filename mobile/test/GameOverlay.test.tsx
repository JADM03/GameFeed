import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { renderWithSettings as render } from './helpers';
import { GameOverlay, PriceLine } from '../src/components/GameOverlay';
import { game } from './helpers';

const g = game({ appid: 10, name: 'Hollow Test', genres: ['Action', 'Indie'], releaseDateRaw: '3 Mar, 2026' });

test('discounted game shows final price, struck initial and badge', async () => {
  await render(<GameOverlay game={g} price={{ initial: 2000, final: 1000, discountPercent: 50, formatted: '$10.00' }} currency="USD" onInfo={jest.fn()} />);
  expect(screen.getByText('Hollow Test')).toBeTruthy();
  expect(screen.getByText('$10.00')).toBeTruthy();
  expect(screen.getByText('$20.00')).toBeTruthy();
  expect(screen.getByText('-50%')).toBeTruthy();
  expect(screen.getByText('3 Mar, 2026')).toBeTruthy();
});
test('the original and the discounted price are written the same way', async () => {
  // Steam's own text ('9,99€') differs from the one the app writes for the original price.
  await render(<GameOverlay game={g} price={{ initial: 1999, final: 999, discountPercent: 50, formatted: '9,99€' }} currency="EUR" onInfo={jest.fn()} />);
  expect(screen.getByText(/^19,99\s€$/)).toBeTruthy();
  expect(screen.getByText(/^9,99\s€$/)).toBeTruthy();
});
test('full price shows no struck price and no badge', async () => {
  await render(<GameOverlay game={g} price={{ initial: 2000, final: 2000, discountPercent: 0, formatted: '$20.00' }} currency="USD" onInfo={jest.fn()} />);
  expect(screen.getAllByText('$20.00')).toHaveLength(1);
  expect(screen.queryByText(/%/)).toBeNull();
});
test('upcoming game shows release text and no price', async () => {
  await render(<GameOverlay game={{ ...g, comingSoon: true, releaseDateRaw: 'Q2 2027' }} currency="USD" onInfo={jest.fn()} />);
  expect(screen.getByText(/Coming soon/)).toBeTruthy();
  expect(screen.getByText(/Q2 2027/)).toBeTruthy();
  expect(screen.queryByText(/\$/)).toBeNull();
});
test('free game says Free to play; genres capped at 3', async () => {
  await render(<GameOverlay game={{ ...g, isFree: true, genres: ['A', 'B', 'C', 'D'] }} currency="USD" onInfo={jest.fn()} />);
  expect(screen.getByText('Free to play')).toBeTruthy();
  expect(screen.getByText('C')).toBeTruthy();
  expect(screen.queryByText('D')).toBeNull();
});
test('info button calls onInfo', async () => {
  const onInfo = jest.fn();
  await render(<GameOverlay game={g} currency="USD" onInfo={onInfo} />);
  await fireEvent.press(screen.getByLabelText('Game details'));
  expect(onInfo).toHaveBeenCalledTimes(1);
});
test('has no volume button', async () => {
  await render(<GameOverlay game={g} currency="USD" onInfo={jest.fn()} />);
  expect(screen.queryByLabelText('Sound on')).toBeNull();
  expect(screen.queryByLabelText('Sound off')).toBeNull();
});
const railLabels = () => screen.getAllByRole('button').map((n) => n.props.accessibilityLabel ?? n.props['aria-label']);
test('for you rail order', async () => {
  await render(<GameOverlay game={g} currency="USD" onInfo={jest.fn()} />);
  expect(railLabels()).toEqual(['Like', 'Comments', 'Save', 'Add to cart', 'Share', 'Game details']);
});
test('discover rail order', async () => {
  await render(<GameOverlay game={g} currency="USD" onInfo={jest.fn()} answers={{ onNotInterested: jest.fn() }} />);
  expect(railLabels()).toEqual(['Not interested', 'Like', 'Comments', 'Save', 'Add to cart', 'Share', 'Game details']);
});
test('no interested button', async () => {
  await render(<GameOverlay game={g} currency="USD" onInfo={jest.fn()} answers={{ onNotInterested: jest.fn() }} />);
  expect(screen.queryByLabelText('Interested')).toBeNull();
});
test('the heart takes its state and action from the feed heart', async () => {
  const toggle = jest.fn();
  await render(<GameOverlay game={g} currency="USD" onInfo={jest.fn()} heart={{ filled: true, toggle }} />);
  // Filled, but the label follows the like, which this game does not have.
  await fireEvent.press(screen.getByLabelText('Like'));
  expect(toggle).toHaveBeenCalledTimes(1);
});
test('a paid game without a price says it is not available in your region', async () => {
  await render(<GameOverlay game={g} currency="USD" onInfo={jest.fn()} />);
  expect(screen.getByText('Not available in your region')).toBeTruthy();
});
test('a free or upcoming game never says it is unavailable', async () => {
  await render(<GameOverlay game={{ ...g, isFree: true }} currency="USD" onInfo={jest.fn()} />);
  expect(screen.queryByText('Not available in your region')).toBeNull();
});
test('an upcoming game without a price does not say unavailable', async () => {
  await render(<GameOverlay game={{ ...g, comingSoon: true }} currency="USD" onInfo={jest.fn()} />);
  expect(screen.queryByText('Not available in your region')).toBeNull();
});
test('a pending price line shows nothing instead of the note', async () => {
  await render(<PriceLine game={g} currency="USD" pending />);
  expect(screen.queryByText('Not available in your region')).toBeNull();
});

test('a hidden gem says so before its genres', async () => {
  await render(<GameOverlay game={{ ...g, reviewCount: 300, positive: 95 }} currency="USD" onInfo={jest.fn()} />);
  expect(screen.getByText('Hidden gem')).toBeTruthy();
});
test('any other game does not', async () => {
  await render(<GameOverlay game={{ ...g, reviewCount: 90000, positive: 95 }} currency="USD" onInfo={jest.fn()} />);
  expect(screen.queryByText('Hidden gem')).toBeNull();
});

test('a discounted price moves to a second line instead of running under the buttons next to it', async () => {
  await render(<PriceLine game={game()} price={{ initial: 2450, final: 245, discountPercent: 90, formatted: '2,45 €' }} currency="EUR" />);
  const row = screen.getByText('-90%').parent!;
  expect(StyleSheet.flatten(row.props.style)).toMatchObject({ flexDirection: 'row', flexWrap: 'wrap' });
});
