import { act, renderHook } from '@testing-library/react-native';
import { useState } from 'react';
import type { CatalogGame } from '@shared/catalog';
import { useViewSession } from '../src/feed/useViewSession';
import { ViewTracker } from '../src/feed/viewTracker';
import { game } from './helpers';

const items: CatalogGame[] = [
  game({ appid: 1, genres: ['Action'] }), game({ appid: 2, genres: ['RPG'] }), game({ appid: 3, genres: ['Puzzle'] }),
];

function setup(initial: { items: CatalogGame[]; paused: boolean }) {
  let t = 0;
  const clock = { advance: (ms: number) => { t += ms; } };
  const tracker = new ViewTracker(() => t);
  const record = jest.fn();
  const markSeen = jest.fn();
  type P = { items: CatalogGame[]; paused: boolean };
  return { clock, tracker, record, markSeen, render: () => renderHook((p: P) => useViewSession({ tracker, record, markSeen, ...p }), { initialProps: initial }) };
}

test('starts measuring the first item once items appear', async () => {
  const s = setup({ items: [], paused: false });
  const { rerender } = await s.render();
  expect(s.tracker.currentAppid).toBeNull();
  await rerender({ items, paused: false });
  expect(s.tracker.currentAppid).toBe(1);
});

test('changing the active item finishes the view, records its signals and marks it seen, then starts the next', async () => {
  const s = setup({ items, paused: false });
  const { result } = await s.render();
  s.clock.advance(500);
  await act(async () => result.current.onActiveChange(1));
  expect(s.record.mock.calls).toEqual([['skip', ['Action']]]);
  expect(s.markSeen.mock.calls).toEqual([[1]]);
  expect(result.current.active).toBe(1);
  expect(s.tracker.currentAppid).toBe(2);

  s.clock.advance(10000); s.tracker.progress(0.95); s.tracker.ended(); s.tracker.ended();
  await act(async () => result.current.onActiveChange(2));
  expect(s.record.mock.calls.slice(1)).toEqual([['complete', ['RPG']], ['replay', ['RPG']]]);
  expect(s.markSeen.mock.calls.slice(1)).toEqual([[2]]);
  expect(s.tracker.currentAppid).toBe(3);
});

test('same index or out-of-range index does nothing', async () => {
  const s = setup({ items, paused: false });
  const { result } = await s.render();
  await act(async () => { result.current.onActiveChange(0); result.current.onActiveChange(7); });
  expect(s.record).not.toHaveBeenCalled();
  expect(s.markSeen).not.toHaveBeenCalled();
  expect(s.tracker.currentAppid).toBe(1);
  expect(result.current.active).toBe(0);
});

test('a view the session did not start is not credited to the outgoing game', async () => {
  const s = setup({ items, paused: false });
  const { result } = await s.render();
  s.tracker.start(99); // someone else replaced the measured view
  await act(async () => result.current.onActiveChange(1));
  expect(s.record).not.toHaveBeenCalled();
  expect(s.markSeen).not.toHaveBeenCalled();
  expect(s.tracker.currentAppid).toBe(2);
});

test('paused time (background or unfocused) does not count as dwell', async () => {
  const s = setup({ items, paused: false });
  const { result, rerender } = await s.render();
  s.clock.advance(1000);
  await rerender({ items, paused: true });
  s.clock.advance(60000);
  await rerender({ items, paused: false });
  s.clock.advance(500);
  await act(async () => result.current.onActiveChange(1));
  // 1.5 s of real viewing is a skip; with the 60 s pause counted it would not be.
  expect(s.record.mock.calls).toEqual([['skip', ['Action']]]);
});
/** Mirrors the feed screen: picking a filter calls reset() and swaps the list in the same update. */
function setupFiltered(initial: CatalogGame[]) {
  const s = setup({ items: initial, paused: false });
  const hook = () => renderHook(() => {
    const [list, setList] = useState(initial);
    const session = useViewSession({ tracker: s.tracker, record: s.record, markSeen: s.markSeen, items: list, paused: false });
    return { ...session, changeFilter: (next: CatalogGame[]) => { session.reset(); setList(next); } };
  });
  return { ...s, hook };
}

test('a filter change discards the current view, goes back to index 0 and starts the new list', async () => {
  const s = setupFiltered(items);
  const { result } = await s.hook();
  await act(async () => result.current.onActiveChange(2));
  s.record.mockClear(); s.markSeen.mockClear();
  s.clock.advance(10000); s.tracker.progress(1);

  await act(async () => result.current.changeFilter([items[1], items[0]]));
  // The view was cut short by the user's filter choice, not by the game: it is not scored.
  expect(s.record).not.toHaveBeenCalled();
  expect(s.markSeen).not.toHaveBeenCalled();
  expect(result.current.active).toBe(0);
  expect(s.tracker.currentAppid).toBe(2);
});

test('a filter change restarts tracking even when the new list starts with the same game', async () => {
  const s = setupFiltered(items);
  const { result } = await s.hook();
  s.clock.advance(500);
  await act(async () => result.current.changeFilter([...items]));
  // Leaving within 2 s because of a chip tap is not a skip.
  expect(s.record).not.toHaveBeenCalled();
  expect(s.markSeen).not.toHaveBeenCalled();
  expect(s.tracker.currentAppid).toBe(1);
  // The new view of the same game is measured from scratch.
  expect(s.tracker.finish()?.stats.dwellMs).toBe(0);
});

test('a filter with no matches stops measuring until items come back', async () => {
  const s = setupFiltered(items);
  const { result } = await s.hook();
  await act(async () => result.current.changeFilter([]));
  expect(s.tracker.currentAppid).toBeNull();
  await act(async () => result.current.changeFilter(items));
  expect(s.tracker.currentAppid).toBe(1);
  expect(s.record).not.toHaveBeenCalled();
  expect(s.markSeen).not.toHaveBeenCalled();
});

test('when another game takes the place of the one on screen, its view starts and the old one counts for nothing', async () => {
  const s = setup({ items, paused: false });
  const { result, rerender } = await s.render();
  await act(async () => result.current.onActiveChange(1));
  s.record.mockClear(); s.markSeen.mockClear();
  await rerender({ items: [items[0], items[2]], paused: false });
  expect(s.tracker.currentAppid).toBe(3);
  expect(s.record).not.toHaveBeenCalled();
  expect(s.markSeen).not.toHaveBeenCalled();
});
