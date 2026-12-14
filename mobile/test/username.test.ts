import { guardTaken } from '../src/social/identityRemote';
import { normalizeUsername, UsernameTakenError, usernameProblem } from '../src/social/username';

test('normalizeUsername trims and lowercases', () => {
  expect(normalizeUsername(' Juan_99 ')).toBe('juan_99');
  expect(normalizeUsername('Juan Perez')).toBe('juan perez');
});

test('usernameProblem', () => {
  expect(usernameProblem('ju')).toBe('length');
  expect(usernameProblem('')).toBe('length');
  expect(usernameProblem('juan perez')).toBe('chars');
  expect(usernameProblem('juán')).toBe('chars');
  expect(usernameProblem('a'.repeat(20))).toBeNull();
  expect(usernameProblem('a'.repeat(21))).toBe('length');
  expect(usernameProblem('juan_99')).toBeNull();
});

describe('guardTaken', () => {
  const denied = Object.assign(new Error('denied'), { code: 'permission-denied' });
  test('passes through success without reading', async () => {
    const isAvailable = jest.fn(async () => true);
    await guardTaken(async () => {}, isAvailable, 'juan');
    expect(isAvailable).not.toHaveBeenCalled();
  });
  test('a denial on a name that now exists is UsernameTakenError', async () => {
    await expect(guardTaken(async () => { throw denied; }, async () => false, 'juan')).rejects.toBeInstanceOf(UsernameTakenError);
  });
  test('a denial on a free name rethrows the original error', async () => {
    await expect(guardTaken(async () => { throw denied; }, async () => true, 'juan')).rejects.toBe(denied);
  });
  test('other errors are rethrown without reading', async () => {
    const isAvailable = jest.fn(async () => false);
    const boom = new Error('offline');
    await expect(guardTaken(async () => { throw boom; }, isAvailable, 'juan')).rejects.toBe(boom);
    expect(isAvailable).not.toHaveBeenCalled();
  });
});
