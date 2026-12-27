import { act, fireEvent, screen } from '@testing-library/react-native';
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { FeedView } from '../src/components/FeedView';
import type { CatalogData } from '../src/data/catalogClient';
import { MuteProvider } from '../src/feed/MuteProvider';
import { PlaybackProvider } from '../src/feed/PlaybackProvider';
import { catalog, prices } from './fixtures';
import { renderWithSettings as render } from './helpers';

jest.mock('expo-router', () => ({
  useIsFocused: () => true,
  useRouter: () => ({ push: jest.fn() }),
}));
// The feed has nothing more to load, whatever the profile says.
jest.mock('../src/feed/useFeed', () => {
  const { catalog: games } = require('./fixtures');
  const items = [games[0]];
  return { useFeed: () => ({ items, loadMore: () => false }) };
});

const data: CatalogData = { catalog: { version: 1, generatedAt: '2026-12-10T00:00:00Z', games: catalog }, prices, region: 'us' };

async function answerTheOnlyGame(source: 'feed' | 'discover') {
  await render(<MuteProvider><PlaybackProvider><FeedView source={source} data={data} filter={{ kind: 'all' }} focused emptyMessage="empty" /></PlaybackProvider></MuteProvider>);
  await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  await fireEvent(screen.getByTestId('long-press-zone'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 772 } } });
  const g = createGestureController(getByGestureTestId('trailer-long-press'));
  await act(async () => { g.begin({ x: 200, y: 300 }); g.activate({ x: 200, y: 300 }); });
  await fireEvent.press(screen.getAllByRole('button', { name: 'Not interested' })[0]);
}

test('answering the last game in for you keeps the list instead of showing the empty state', async () => {
  await answerTheOnlyGame('feed');
  expect(screen.queryByText('empty')).toBeNull();
  expect(screen.getByText(catalog[0].name)).toBeTruthy();
});

test('answering the last game in discover shows the empty state', async () => {
  await answerTheOnlyGame('discover');
  expect(screen.getByText('empty')).toBeTruthy();
});
