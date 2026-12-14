import { displayedLikes, emptyLikes, type LikesState } from '../src/social/likes';
import { loadLikes, saveLikes } from '../src/social/likesStore';
import { likesFromDocs } from '../src/social/likesRemote';
import { memoryStore } from './helpers';

const state = (liked: Record<string, number> = {}, unliked: LikesState['unliked'] = {}): LikesState => ({ liked, unliked });
const GEN = 1000;

describe('displayedLikes', () => {
  test('a like newer than the catalog adds one', () => {
    expect(displayedLikes(10, 5, state({ '5': GEN + 1 }), GEN)).toBe(11);
  });
  test('a like the catalog already includes adds nothing', () => {
    expect(displayedLikes(10, 5, state({ '5': GEN - 1 }), GEN)).toBe(10);
    expect(displayedLikes(10, 5, state({ '5': GEN }), GEN)).toBe(10);
  });
  test('removing a like the catalog included subtracts one', () => {
    expect(displayedLikes(10, 5, state({}, { '5': { likedAt: GEN - 1, unlikedAt: GEN + 1 } }), GEN)).toBe(9);
  });
  test('removing a like newer than the catalog changes nothing', () => {
    expect(displayedLikes(10, 5, state({}, { '5': { likedAt: GEN + 1, unlikedAt: GEN + 2 } }), GEN)).toBe(10);
  });
  test('a catalog generated after the unlike no longer subtracts', () => {
    expect(displayedLikes(9, 5, state({}, { '5': { likedAt: GEN - 1, unlikedAt: GEN } }), GEN + 1)).toBe(9);
  });
  test('re-liked after the unlike on the same catalog: +1 and the tombstone -1 cancel', () => {
    expect(displayedLikes(10, 5, state({ '5': GEN + 5 }, { '5': { likedAt: GEN - 1, unlikedAt: GEN + 2 } }), GEN)).toBe(10);
  });
  test('never below zero', () => {
    expect(displayedLikes(0, 5, state({}, { '5': { likedAt: GEN - 1, unlikedAt: GEN + 1 } }), GEN)).toBe(0);
  });
  test('other games are not affected', () => {
    expect(displayedLikes(10, 6, state({ '5': GEN + 1 }, { '7': { likedAt: 1, unlikedAt: 2 } }), GEN)).toBe(10);
  });
  test('a catalog from before your like shows +1, and the next one that includes it does not show +2', () => {
    const s = state({ '5': 5000 });
    expect(displayedLikes(3, 5, s, 4000)).toBe(4);
    expect(displayedLikes(4, 5, s, 6000)).toBe(4);
  });
});

describe('likesStore', () => {
  test('keeps one key per uid and round-trips', async () => {
    const store = memoryStore();
    const s = state({ '5': 9 }, { '6': { likedAt: 3, unlikedAt: 4 } });
    await saveLikes(store, 'u1', s);
    expect(await loadLikes(store, 'u1')).toEqual(s);
    expect(await loadLikes(store, 'u2')).toEqual(emptyLikes());
    expect(await store.getItem('likes:v1:u1')).not.toBeNull();
  });
  test('malformed content reads as empty and bad entries are dropped', async () => {
    expect(await loadLikes(memoryStore({ 'likes:v1:u': '{nope' }), 'u')).toEqual(emptyLikes());
    const raw = JSON.stringify({ liked: { '5': 9, x: 1, '6': 'a' }, unliked: [1] });
    expect(await loadLikes(memoryStore({ 'likes:v1:u': raw }), 'u')).toEqual(state({ '5': 9 }));
  });
  test('a tombstone saved as a bare number reads as an empty interval, which counts for nothing', async () => {
    const raw = JSON.stringify({ liked: {}, unliked: { '5': 9, '6': { likedAt: 1, unlikedAt: 'x' } } });
    const loaded = await loadLikes(memoryStore({ 'likes:v1:u': raw }), 'u');
    expect(loaded.unliked).toEqual({ '5': { likedAt: 9, unlikedAt: 9 } });
    expect(displayedLikes(10, 5, loaded, 9)).toBe(10);
  });
});

describe('likesFromDocs', () => {
  test('keeps well-formed docs whose id matches the appid', () => {
    expect(likesFromDocs([
      { id: '5', data: { appid: 5, likedAt: 10 } },
      { id: '6', data: { appid: 7, likedAt: 10 } },
      { id: '8', data: { appid: 8 } },
      { id: '9', data: null },
    ])).toEqual({ '5': 10 });
  });
});
