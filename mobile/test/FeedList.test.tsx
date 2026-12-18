import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderWithSettings as render } from './helpers';
import { Image } from 'expo-image';
import * as expoVideo from 'expo-video';
import { ScrollView } from 'react-native';
import { FeedList } from '../src/components/FeedList';
import { ViewTracker } from '../src/feed/viewTracker';
import { catalog, prices } from './fixtures';

const items = catalog.slice(0, 5);
const scroll = (y: number) => ({ nativeEvent: { contentOffset: { x: 0, y } } });

async function renderList(onActiveChange: jest.Mock) {
  await render(
    <FeedList
      items={items} prices={prices} platform="native" active={0} muted paused={false} userPaused={false} onTogglePause={jest.fn()}
      tracker={new ViewTracker()} onActiveChange={onActiveChange} onToggleMute={jest.fn()} onInfo={jest.fn()} listKey="all"
    />,
  );
  await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  return screen.getByTestId('feed-pager');
}

test('a drag that ends aligned to a page settles it without waiting for momentum, only once', async () => {
  const onActiveChange = jest.fn();
  const list = await renderList(onActiveChange);
  await fireEvent(list, 'scrollEndDrag', scroll(800));
  expect(onActiveChange.mock.calls).toEqual([[1]]);
  // Platforms that still send a momentum end for the same page must not activate it again.
  await fireEvent(list, 'momentumScrollEnd', scroll(800));
  expect(onActiveChange.mock.calls).toEqual([[1]]);
});

test('a drag that ends between pages waits for the momentum end', async () => {
  const onActiveChange = jest.fn();
  const list = await renderList(onActiveChange);
  await fireEvent(list, 'scrollEndDrag', scroll(1300));
  expect(onActiveChange).not.toHaveBeenCalled();
  await fireEvent(list, 'momentumScrollEnd', scroll(1600));
  expect(onActiveChange.mock.calls).toEqual([[2]]);
});

test('a slow drag that snaps without momentum still changes the trailer', async () => {
  const onActiveChange = jest.fn();
  const list = await renderList(onActiveChange);
  await fireEvent(list, 'scrollEndDrag', scroll(300));
  expect(onActiveChange).not.toHaveBeenCalled();
  await fireEvent(list, 'scroll', scroll(800));
  expect(onActiveChange.mock.calls).toEqual([[1]]);
});

test('chained fast swipes end on the last page', async () => {
  const onActiveChange = jest.fn();
  const list = await renderList(onActiveChange);
  await fireEvent(list, 'momentumScrollEnd', scroll(1120));
  expect(onActiveChange.mock.calls).toEqual([[1]]);
  await fireEvent(list, 'scroll', scroll(1600));
  expect(onActiveChange.mock.calls).toEqual([[1], [2]]);
});

test('a scroll position between pages does not change the trailer', async () => {
  const onActiveChange = jest.fn();
  const list = await renderList(onActiveChange);
  await fireEvent(list, 'scroll', scroll(500));
  expect(onActiveChange).not.toHaveBeenCalled();
});

describe('filter change', () => {
  // expo-video resolves to mobile/__mocks__/expo-video.tsx (see TrailerItem.test.tsx); import it through 'expo-video'.
  const { players, resetPlayers } = expoVideo as unknown as typeof import('../__mocks__/expo-video');
  const scrollTo = ScrollView.prototype.scrollTo as jest.Mock;
  let prefetch: jest.SpyInstance;
  beforeEach(() => {
    resetPlayers();
    scrollTo.mockClear();
    prefetch = jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
  });
  afterEach(() => prefetch.mockRestore());

  const element = (list: typeof items, listKey: string) => (
    <FeedList
      items={list} prices={prices} platform="native" active={0} muted paused={false} userPaused={false} onTogglePause={jest.fn()}
      tracker={new ViewTracker()} onActiveChange={jest.fn()} onToggleMute={jest.fn()} onInfo={jest.fn()} listKey={listKey}
    />
  );
  async function mount(list: typeof items, listKey: string) {
    await render(element(list, listKey));
    await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  }

  test('a new list key keeps the list mounted and scrolls it back to the top', async () => {
    await mount(items, 'all');
    const before = [...players];
    expect(before.length).toBeGreaterThan(0);
    expect(scrollTo).not.toHaveBeenCalled();
    await screen.rerender(element(items, 'genre:RPG'));
    // Same first items: their cells (and players) survive instead of being rebuilt from scratch.
    expect(players).toEqual(before);
    before.forEach((p) => expect(p.release).not.toHaveBeenCalled());
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 0, animated: false }));
  });

  test('the covers of the next items are prefetched for every new list', async () => {
    await mount(items, 'all');
    expect(prefetch).toHaveBeenCalledWith(items.slice(0, 6).map((g) => g.trailer.thumbnail));
    const next = catalog.slice(10, 20);
    await screen.rerender(element(next, 'genre:RPG'));
    expect(prefetch).toHaveBeenLastCalledWith(next.slice(0, 6).map((g) => g.trailer.thumbnail));
  });
});

test('scroll ends left over from the previous list are ignored for a moment after a filter change', async () => {
  jest.useFakeTimers();
  try {
    const onActiveChange = jest.fn();
    await render(
      <FeedList
        items={items} prices={prices} platform="native" active={0} muted paused={false} userPaused={false} onTogglePause={jest.fn()}
        tracker={new ViewTracker()} onActiveChange={onActiveChange} onToggleMute={jest.fn()} onInfo={jest.fn()} listKey="all"
      />,
    );
    await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
    await screen.rerender(
      <FeedList
        items={catalog.slice(10, 15)} prices={prices} platform="native" active={0} muted paused={false} userPaused={false} onTogglePause={jest.fn()}
        tracker={new ViewTracker()} onActiveChange={onActiveChange} onToggleMute={jest.fn()} onInfo={jest.fn()} listKey="genre:RPG"
      />,
    );
    const list = screen.getByTestId('feed-pager');
    // A swipe on the old list was still moving when the filter changed.
    await fireEvent(list, 'momentumScrollEnd', scroll(800));
    await fireEvent(list, 'scrollEndDrag', scroll(1600));
    expect(onActiveChange).not.toHaveBeenCalled();
    // Real swipes on the new list are handled again once the moment has passed.
    await act(async () => { jest.advanceTimersByTime(300); });
    await fireEvent(list, 'momentumScrollEnd', scroll(800));
    expect(onActiveChange.mock.calls).toEqual([[1]]);
  } finally {
    jest.useRealTimers();
  }
});

test('while scrubbing, the feed list cannot scroll', async () => {
  const { players, resetPlayers } = expoVideo as unknown as typeof import('../__mocks__/expo-video');
  resetPlayers();
  const list = await renderList(jest.fn());
  expect(list.props.scrollEnabled).not.toBe(false);
  players[0].duration = 60;
  await act(async () => players[0].emit('timeUpdate', { currentTime: 5 }));
  const bar = screen.getByTestId('timeline');
  await fireEvent(bar, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 200, height: 28 } } });
  await fireEvent(bar, 'responderGrant', { nativeEvent: { locationX: 50 } });
  expect(screen.getByTestId('feed-pager').props.scrollEnabled).toBe(false);
  await fireEvent(bar, 'responderRelease', { nativeEvent: { locationX: 50 } });
  expect(screen.getByTestId('feed-pager').props.scrollEnabled).not.toBe(false);
});
