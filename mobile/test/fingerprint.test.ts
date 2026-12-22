import { fingerprintOf, NOTHING, sameFingerprint, skippedIn } from '../src/sync/fingerprint';
import { createKnownStore } from '../src/sync/known';
import { memoryStore } from './helpers';

test('the fingerprint is how many documents there are and the sum of their dates', () => {
  expect(fingerprintOf({})).toEqual(NOTHING);
  expect(fingerprintOf({ a: 5, b: 7 })).toEqual({ count: 2, sum: 12 });
  expect(sameFingerprint({ count: 2, sum: 12 }, { count: 2, sum: 12 })).toBe(true);
  expect(sameFingerprint({ count: 2, sum: 12 }, { count: 1, sum: 12 })).toBe(false);
  expect(sameFingerprint({ count: 2, sum: 12 }, { count: 2, sum: 13 })).toBe(false);
});

test('documents the app drops still count, so the totals match the server', () => {
  const raw = [{ id: '1', data: { updatedAt: 5 } }, { id: '2', data: { updatedAt: 7 } }, { id: '3', data: { updatedAt: 'x' } }, { id: '4', data: null }];
  expect(skippedIn(raw, { '1': {} }, 'updatedAt')).toEqual({ count: 1, sum: 7 });
});

describe('what is known of the server', () => {
  const known = { times: { '1': 5 }, skipped: NOTHING };
  test('is only given back for the account it belongs to, until it is cleared', async () => {
    const s = createKnownStore(memoryStore(), 'k');
    expect(await s.load('u1')).toBeNull();
    await s.save('u1', known);
    expect(await s.load('u1')).toEqual(known);
    expect(await s.load('u2')).toBeNull();
    await s.clear();
    expect(await s.load('u1')).toBeNull();
  });
  test.each(['{bad', 'null', '{"uid":"u1"}', '{"uid":"u1","times":{"1":"x"},"skipped":{"count":0,"sum":0}}', '{"uid":"u1","times":{},"skipped":{}}'])(
    'is ignored when the stored value is broken: %s', async (raw) => {
      expect(await createKnownStore(memoryStore({ k: raw }), 'k').load('u1')).toBeNull();
    });
  test('a store that fails counts as knowing nothing, and never throws', async () => {
    const broken = { getItem: () => Promise.reject(new Error('x')), setItem: () => Promise.reject(new Error('x')), removeItem: () => Promise.reject(new Error('x')) };
    const s = createKnownStore(broken, 'k');
    expect(await s.load('u1')).toBeNull();
    await s.save('u1', known);
    await s.clear();
  });
});
