import { decide, UNDECIDED } from '../src/feed/shownItems';
import { game } from './helpers';

const built = [1, 2, 3, 4, 5].map((appid) => game({ appid }));
const gone = (map: Record<number, 'hidden' | 'dropped'>) => (appid: number) => map[appid] ?? null;
const removed = (d: { removed: ReadonlySet<number> }) => [...d.removed];

test('a hidden game ahead leaves the list; the current one and the ones already passed stay', () => {
  const d = decide(UNDECIDED, built, gone({ 1: 'hidden', 3: 'hidden', 5: 'hidden' }), 2, 2);
  expect(removed(d)).toEqual([4]);
});

test('going back does not make the games already seen leave', () => {
  expect(removed(decide(UNDECIDED, built, gone({ 3: 'hidden' }), 0, 3))).toEqual([]);
});

test('a decision is final: what left never comes back and what stayed never leaves', () => {
  const map = gone({ 1: 'hidden', 4: 'hidden' });
  const first = decide(UNDECIDED, built, map, 1, 1);
  expect(removed(first)).toEqual([3]);
  expect(removed(decide(first, built, map, 4, 4))).toEqual([3]);
  const dropped = decide(first, built, gone({ 1: 'dropped', 4: 'hidden' }), 0, 1);
  expect(removed(dropped)).toEqual([3]);
});

test('a store game that must not show leaves when it is ahead or on screen, and stays once passed', () => {
  expect(removed(decide(UNDECIDED, built, gone({ 1: 'dropped', 2: 'dropped', 4: 'dropped' }), 1, 1))).toEqual([1, 3]);
});

test('nothing new keeps the same object', () => {
  const map = gone({ 4: 'hidden' });
  const first = decide(UNDECIDED, built, map, 0, 0);
  expect(decide(first, built, map, 1, 1)).toBe(first);
  expect(decide(UNDECIDED, built, gone({}), 0, 0)).toBe(UNDECIDED);
});
