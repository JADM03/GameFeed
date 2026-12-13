import { createFileStore, migrateFromAsyncStorage } from '../src/data/fileStore';
import { __reset } from '../__mocks__/expo-file-system';
import { memoryStore } from './helpers';

beforeEach(() => __reset());

test('stores, reads and removes values as files', async () => {
  const store = createFileStore();
  await store.setItem('prices:v1:es', '{"a":1}');
  expect(await store.getItem('prices:v1:es')).toBe('{"a":1}');
  await store.setItem('prices:v1:es', '{"a":2}');
  expect(await store.getItem('prices:v1:es')).toBe('{"a":2}');
  await store.removeItem('prices:v1:es');
  expect(await store.getItem('prices:v1:es')).toBeNull();
});
test('returns null for a missing key', async () => {
  const store = createFileStore();
  expect(await store.getItem('catalog:v1')).toBeNull();
  await expect(store.removeItem('catalog:v1')).resolves.toBeUndefined();
});
test('keeps keys apart and separates directories', async () => {
  const a = createFileStore('a');
  const b = createFileStore('b');
  await a.setItem('x:1', 'one');
  await a.setItem('x_1', 'two');
  expect(await a.getItem('x:1')).toBe('one');
  expect(await a.getItem('x_1')).toBe('two');
  expect(await b.getItem('x:1')).toBeNull();
});
test('migrateFromAsyncStorage copies present keys, removes them from the source and leaves failures in place', async () => {
  const from = memoryStore({ k1: 'v1', k2: 'v2' });
  const base = memoryStore();
  const to = { ...base, setItem: async (k: string, v: string) => { if (k === 'k2') throw new Error('disk full'); await base.setItem(k, v); } };
  await migrateFromAsyncStorage(from, to, ['k1', 'k2', 'missing']);
  expect(await base.getItem('k1')).toBe('v1');
  expect(await from.getItem('k1')).toBeNull();
  expect(await from.getItem('k2')).toBe('v2');
  expect(await base.getItem('missing')).toBeNull();
});
