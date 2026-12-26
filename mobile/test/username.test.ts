import { guardTaken } from '../src/social/identityRemote';
import { newUsernameProblem, normalizeUsername, UsernameTakenError, usernameProblem } from '../src/social/username';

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
    const ownerOf = jest.fn(async () => null);
    await guardTaken(async () => {}, ownerOf, 'juan', 'u1');
    expect(ownerOf).not.toHaveBeenCalled();
  });
  test('a denial on a name that now belongs to someone else is UsernameTakenError', async () => {
    await expect(guardTaken(async () => { throw denied; }, async () => 'u2', 'juan', 'u1')).rejects.toBeInstanceOf(UsernameTakenError);
  });
  test('a denial on a name that is already mine means an earlier attempt committed: success', async () => {
    await expect(guardTaken(async () => { throw denied; }, async () => 'u1', 'juan', 'u1')).resolves.toBeUndefined();
  });
  test('a denial on a free name rethrows the original error', async () => {
    await expect(guardTaken(async () => { throw denied; }, async () => null, 'juan', 'u1')).rejects.toBe(denied);
  });
  test('other errors are rethrown without reading', async () => {
    const ownerOf = jest.fn(async () => 'u2');
    const boom = new Error('offline');
    await expect(guardTaken(async () => { throw boom; }, ownerOf, 'juan', 'u1')).rejects.toBe(boom);
    expect(ownerOf).not.toHaveBeenCalled();
  });
});

test('a new name cannot be offensive, but the format comes first', () => {
  expect(newUsernameProblem('juan_99')).toBeNull();
  expect(newUsernameProblem('el_subnormal')).toBe('offensive');
  expect(newUsernameProblem('subnormal!')).toBe('chars');
});
