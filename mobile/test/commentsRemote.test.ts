import { commentsFromDocs } from '../src/social/commentsRemote';

const ts = (ms: number) => ({ toMillis: () => ms });
const base = { uid: 'A', username: 'a', text: 'hi', createdAt: ts(5000), likes: 2, replies: 1, deleted: false };

describe('commentsFromDocs', () => {
  it('converts valid comments', () => {
    expect(commentsFromDocs([{ id: 'A_1', data: base }], null)).toEqual([
      { id: 'A_1', parent: null, uid: 'A', username: 'a', text: 'hi', createdAt: 5000, likes: 2, replies: 1, deleted: false },
    ]);
  });
  it('zeroes replies on replies and sets the parent', () => {
    const out = commentsFromDocs([{ id: 'B_1', data: { ...base, replies: undefined } }], 'A_1');
    expect(out[0]).toMatchObject({ parent: 'A_1', replies: 0 });
  });
  it('drops malformed documents', () => {
    const docs = [
      { id: 'A_1', data: null },
      { id: 'A_2', data: { ...base, text: undefined } },
      { id: 'A_3', data: { ...base, createdAt: null } },
      { id: 'A_4', data: { ...base, likes: 'x' } },
      { id: 'A_5', data: { ...base, deleted: 'no' } },
      { id: 'A_6', data: base },
    ];
    expect(commentsFromDocs(docs, null).map((c) => c.id)).toEqual(['A_6']);
  });
});

describe('reports of a comment', () => {
  it('are read when there are some and no moderator said it is fine', () => {
    const of = (over: object) => commentsFromDocs([{ id: 'A_1', data: { ...base, ...over } }], null)[0].reports;
    expect(of({ reports: 3 })).toBe(3);
    expect(of({ reports: 3, reviewed: true })).toBeUndefined();
    expect(of({})).toBeUndefined();
  });
});
