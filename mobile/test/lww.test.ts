import { NOTHING } from '../src/sync/fingerprint';
import { mergeLww, syncLww, type LwwRemote, type Versioned } from '../src/sync/lww';

interface Row extends Versioned { id: string; v: number }
const row = (id: string, v: number, updatedAt: number, deleted = false): Row => ({ id, v, updatedAt, deleted });
const same = (a: Row, b: Row) => a.id === b.id && a.v === b.v && a.updatedAt === b.updatedAt && a.deleted === b.deleted;

describe('mergeLww', () => {
  it('the newer side wins per key', () => {
    const { merged, toPush } = mergeLww({ a: row('a', 1, 20), b: row('b', 1, 5) }, { a: row('a', 2, 10), b: row('b', 2, 9) }, same);
    expect(merged.a.v).toBe(1);
    expect(merged.b.v).toBe(2);
    expect(toPush.map((r) => r.id)).toEqual(['a']);
  });

  it('a tie keeps local', () => {
    const { merged, toPush } = mergeLww({ a: row('a', 1, 10) }, { a: row('a', 2, 10) }, same);
    expect(merged.a.v).toBe(1);
    expect(toPush).toHaveLength(1);
  });

  it('a newer tombstone beats an older add', () => {
    const { merged, toPush } = mergeLww({ a: row('a', 1, 20, true) }, { a: row('a', 1, 10) }, same);
    expect(merged.a.deleted).toBe(true);
    expect(toPush).toHaveLength(1);
  });

  it('keeps remote-only and pushes local-only keys', () => {
    const { merged, toPush } = mergeLww({ l: row('l', 1, 1) }, { r: row('r', 1, 1) }, same);
    expect(Object.keys(merged).sort()).toEqual(['l', 'r']);
    expect(toPush.map((r) => r.id)).toEqual(['l']);
  });

  it('toPush excludes equal entries', () => {
    const { toPush } = mergeLww({ a: row('a', 1, 10) }, { a: row('a', 1, 10) }, same);
    expect(toPush).toEqual([]);
  });
});

describe('syncLww', () => {
  it('pushes local winners and returns the merge', async () => {
    const push = jest.fn().mockResolvedValue(undefined);
    const remote: LwwRemote<Row> = { check: async () => NOTHING, pull: async () => ({ docs: { a: row('a', 2, 10) }, skipped: NOTHING }), push };
    const out = await syncLww('u', { a: row('a', 1, 20) }, { remote, same });
    expect(out.a.v).toBe(1);
    expect(push).toHaveBeenCalledWith('u', [row('a', 1, 20)]);
  });

  it('does not push when isCurrent is false after the pull', async () => {
    const push = jest.fn();
    const remote: LwwRemote<Row> = { check: async () => NOTHING, pull: async () => ({ docs: {}, skipped: NOTHING }), push };
    await expect(syncLww('u', { a: row('a', 1, 1) }, { remote, same, isCurrent: () => false }))
      .rejects.toThrow('session changed during sync');
    expect(push).not.toHaveBeenCalled();
  });
});
