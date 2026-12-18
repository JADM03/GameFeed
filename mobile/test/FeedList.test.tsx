import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderWithSettings as render } from './helpers';
import { Image } from 'expo-image';
import * as expoVideo from 'expo-video';
import { ScrollView } from 'react-native';
import { createRef } from 'react';
import { FeedList, type FeedListHandle } from '../src/components/FeedList';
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
  jest.useFakeTimers();
  const onActiveChange = jest.fn();
  const list = await renderList(onActiveChange);
  await fireEvent(list, 'scrollEndDrag', scroll(300));
  expect(onActiveChange).not.toHaveBeenCalled();
  await fireEvent(list, 'scroll', scroll(800));
  expect(onActiveChange).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(onActiveChange.mock.calls).toEqual([[1]]);
  jest.useRealTimers();
});

test('chained fast swipes end on the last page', async () => {
  jest.useFakeTimers();
  const onActiveChange = jest.fn();
  const list = await renderList(onActiveChange);
  await fireEvent(list, 'momentumScrollEnd', scroll(1120));
  expect(onActiveChange.mock.calls).toEqual([[1]]);
  await fireEvent(list, 'scroll', scroll(1600));
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(onActiveChange.mock.calls).toEqual([[1], [2]]);
  jest.useRealTimers();
});

test('an aligned offset sampled mid-drag does not activate that page', async () => {
  jest.useFakeTimers();
  const onActiveChange = jest.fn();
  const list = await renderList(onActiveChange);
  await fireEvent(list, 'scrollBeginDrag', scroll(0));
  await fireEvent(list, 'scroll', scroll(800));
  await act(async () => { jest.advanceTimersByTime(50); });
  await fireEvent(list, 'scroll', scroll(1100));
  await act(async () => { jest.advanceTimersByTime(50); });
  expect(onActiveChange).not.toHaveBeenCalled();
  await fireEvent(list, 'scrollEndDrag', scroll(1100));
  await fireEvent(list, 'scroll', scroll(1600));
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(onActiveChange.mock.calls).toEqual([[2]]);
  jest.useRealTimers();
});

test('idle scroll events during a scrollToIndex animation end on the target page', async () => {
  jest.useFakeTimers();
  const onActiveChange = jest.fn();
  const handle = createRef<FeedListHandle>();
  await render(
    <FeedList
      ref={handle}
      items={items} prices={prices} platform="native" active={0} muted paused={false} userPaused={false} onTogglePause={jest.fn()}
      tracker={new ViewTracker()} onActiveChange={onActiveChange} onToggleMute={jest.fn()} onInfo={jest.fn()} listKey="all"
    />,
  );
  await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  const list = screen.getByTestId('feed-pager');
  await act(async () => { handle.current!.scrollToIndex(2); });
  expect(onActiveChange.mock.calls).toEqual([[2]]);
  await fireEvent(list, 'scroll', scroll(0));
  await act(async () => { jest.advanceTimersByTime(16); });
  await fireEvent(list, 'scroll', scroll(800));
  await act(async () => { jest.advanceTimersByTime(16); });
  await fireEvent(list, 'scroll', scroll(1600));
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(onActiveChange.mock.calls).toEqual([[2]]);
  jest.useRealTimers();
});

async function renderHandle(platform: 'web' | 'native', onActiveChange: jest.Mock) {
  const handle = createRef<FeedListHandle>();
  await render(
    <FeedList
      ref={handle}
      items={items} prices={prices} platform={platform} active={0} muted paused={false} userPaused={false} onTogglePause={jest.fn()}
      tracker={new ViewTracker()} onActiveChange={onActiveChange} onToggleMute={jest.fn()} onInfo={jest.fn()} listKey="all"
    />,
  );
  await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 400, height: 800 } } });
  return { handle, list: screen.getByTestId('feed-pager') };
}

test('scroll ends at the old offset right after scrollToIndex do not revert the target', async () => {
  jest.useFakeTimers();
  const onActiveChange = jest.fn();
  const { handle, list } = await renderHandle('native', onActiveChange);
  await act(async () => { handle.current!.scrollToIndex(2); });
  await fireEvent(list, 'momentumScrollEnd', scroll(0));
  await fireEvent(list, 'scrollEndDrag', scroll(800));
  expect(onActiveChange.mock.calls).toEqual([[2]]);
  jest.useRealTimers();
});

test('web: a scroll that comes to rest elsewhere after scrollToIndex is followed', async () => {
  jest.useFakeTimers();
  const onActiveChange = jest.fn();
  const { handle, list } = await renderHandle('web', onActiveChange);
  await act(async () => { handle.current!.scrollToIndex(2); });
  await fireEvent(list, 'scroll', scroll(2400));
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(onActiveChange.mock.calls).toEqual([[2], [3]]);
  jest.useRealTimers();
});

test('scrollToIndex to the current page does not block a later swipe', async () => {
  jest.useFakeTimers();
  const onActiveChange = jest.fn();
  const { handle, list } = await renderHandle('web', onActiveChange);
  await act(async () => { handle.current!.scrollToIndex(0); });
  await fireEvent(list, 'scroll', scroll(1600));
  await act(async () => { jest.advanceTimersByTime(200); });
  expect(onActiveChange.mock.calls).toEqual([[2]]);
  jest.useRealTimers();
});

test('the guard of a scrollToIndex without scroll events expires', async () => {
  jest.useFakeTimers();
  const onActiveChange = jest.fn();
  const { handle, list } = await renderHandle('native', onActiveChange);
  await act(async () => { handle.current!.scrollToIndex(2); });
  await act(async () => { jest.advanceTimersByTime(1000); });
  await fireEvent(list, 'momentumScrollEnd', scroll(2400));
  expect(onActiveChange.mock.calls).toEqual([[2], [3]]);
  jest.useRealTimers();
});

test('two scrollToIndex calls back to back each activate immediately', async () => {
  jest.useFakeTimers();
  const onActiveChange = jest.fn();
  const { handle } = await renderHandle('native', onActiveChange);
  await act(async () => { handle.current!.scrollToIndex(2); });
  await act(async () => { handle.current!.scrollToIndex(3); });
  expect(onActiveChange.mock.calls).toEqual([[2], [3]]);
  jest.useRealTimers();
});

test('a scroll position is not activated while scrolling is still going on', async () => {
  jest.useFakeTimers();
  const onActiveChange = jest.fn();
  const list = await renderList(onActiveChange);
  await fireEvent(list, 'scroll', scroll(800));
  await act(async () => { jest.advanceTimersByTime(100); });
  await fireEvent(list, 'scroll', scroll(900));
  await act(async () => { jest.advanceTimersByTime(100); });
  expect(onActiveChange).not.toHaveBeenCalled();
  jest.useRealTimers();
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

describe('landscape layout', () => {
  const scrollTo = ScrollView.prototype.scrollTo as jest.Mock;
  const layout = (width: number, height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });
  async function mountActive(onActiveChange: jest.Mock, active = 1) {
    await render(
      <FeedList
        items={items} prices={prices} platform="native" active={active} muted paused={false} userPaused={false} onTogglePause={jest.fn()}
        tracker={new ViewTracker()} onActiveChange={onActiveChange} onToggleMute={jest.fn()} onInfo={jest.fn()} listKey="all"
      />,
    );
    await fireEvent(screen.getByTestId('feed-list'), 'layout', layout(400, 800));
    return screen.getByTestId('feed-pager');
  }
  const rotate = (width: number, height: number) => fireEvent(screen.getByTestId('feed-list'), 'layout', layout(width, height));
  beforeEach(() => { jest.useFakeTimers(); scrollTo.mockClear(); });
  afterEach(() => jest.useRealTimers());

  test('a landscape layout does not change the active trailer', async () => {
    const onActiveChange = jest.fn();
    const list = await mountActive(onActiveChange);
    await rotate(800, 400);
    // The list keeps its portrait page height: it is not resized to the landscape one.
    await fireEvent(list, 'momentumScrollEnd', scroll(2000));
    await fireEvent(list, 'scrollEndDrag', scroll(1600));
    await fireEvent(list, 'scroll', scroll(1200));
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(onActiveChange).not.toHaveBeenCalled();
  });

  test('on web a wide layout after a portrait one is still laid out and keeps activating', async () => {
    const onActiveChange = jest.fn();
    await render(
      <FeedList
        items={items} prices={prices} platform="web" active={1} muted paused={false} userPaused={false} onTogglePause={jest.fn()}
        tracker={new ViewTracker()} onActiveChange={onActiveChange} onToggleMute={jest.fn()} onInfo={jest.fn()} listKey="all"
      />,
    );
    await fireEvent(screen.getByTestId('feed-list'), 'layout', layout(400, 800));
    await rotate(800, 400);
    // The window is now wide: pages follow it (400 high), they are not frozen at the portrait 800.
    await fireEvent(screen.getByTestId('feed-pager'), 'momentumScrollEnd', scroll(800));
    expect(onActiveChange).toHaveBeenCalledWith(2);
  });

  test('an idle settle scheduled just before the rotation cannot activate a page', async () => {
    const onActiveChange = jest.fn();
    const list = await mountActive(onActiveChange);
    await fireEvent(list, 'scroll', scroll(1600));
    await rotate(800, 400);
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(onActiveChange).not.toHaveBeenCalled();
  });

  test('a scrollToIndex during landscape does not activate either', async () => {
    const onActiveChange = jest.fn();
    const handle = createRef<FeedListHandle>();
    await render(
      <FeedList
        ref={handle} items={items} prices={prices} platform="native" active={0} muted paused={false} userPaused={false} onTogglePause={jest.fn()}
        tracker={new ViewTracker()} onActiveChange={onActiveChange} onToggleMute={jest.fn()} onInfo={jest.fn()} listKey="all"
      />,
    );
    await fireEvent(screen.getByTestId('feed-list'), 'layout', layout(400, 800));
    await rotate(800, 400);
    await act(async () => { handle.current!.scrollToIndex(2); });
    expect(onActiveChange).not.toHaveBeenCalled();
  });

  test('back in portrait the list returns to the active trailer and scrolls decide again', async () => {
    const onActiveChange = jest.fn();
    const list = await mountActive(onActiveChange);
    await rotate(800, 400);
    await fireEvent(list, 'scroll', scroll(300));
    await rotate(400, 800);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 800, animated: false }));
    // The stale offset scheduled while rotated is gone.
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(onActiveChange).not.toHaveBeenCalled();
    await fireEvent(list, 'momentumScrollEnd', scroll(1600));
    expect(onActiveChange.mock.calls).toEqual([[2]]);
  });
});

test('a feed that is wide from the start (web window, tablet) still lays out', async () => {
  await render(
    <FeedList
      items={items} prices={prices} platform="native" active={0} muted paused={false} userPaused={false} onTogglePause={jest.fn()}
      tracker={new ViewTracker()} onActiveChange={jest.fn()} onToggleMute={jest.fn()} onInfo={jest.fn()} listKey="all"
    />,
  );
  await fireEvent(screen.getByTestId('feed-list'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 1200, height: 700 } } });
  expect(screen.getByTestId('feed-pager')).toBeTruthy();
});
