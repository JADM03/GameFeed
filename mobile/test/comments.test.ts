import { commentLikeKey, relativeTime, validCommentText, visibleComments, type CommentItem } from '../src/social/comments';
import { FEED_CONFIG } from '../src/feed/config';

const item = (o: Partial<CommentItem>): CommentItem => ({
  id: 'A_1', parent: null, uid: 'A', username: 'a', text: 't', createdAt: 0, likes: 0, replies: 0, deleted: false, ...o,
});

describe('validCommentText', () => {
  it('trims and bounds the length', () => {
    expect(validCommentText('   ')).toBe(false);
    expect(validCommentText('\n \n')).toBe(false);
    expect(validCommentText('a')).toBe(true);
    expect(validCommentText('x'.repeat(500))).toBe(true);
    expect(validCommentText('x'.repeat(501))).toBe(false);
    expect(validCommentText('  hola  ')).toBe(true);
  });
});

describe('commentLikeKey', () => {
  it('builds keys for comments and replies', () => {
    expect(commentLikeKey(730, 'A_1', null)).toBe('730_A_1');
    expect(commentLikeKey(730, 'B_2', 'A_1')).toBe('730_A_1_B_2');
  });
});

describe('relativeTime', () => {
  const now = 1_700_000_000_000;
  it('formats by magnitude', () => {
    expect(relativeTime(now - 30_000, now, 'en')).toBe('now');
    expect(relativeTime(now - 30_000, now, 'es')).toBe('ahora');
    expect(relativeTime(now - 5 * 60_000, now, 'en')).toBe('5 min');
    expect(relativeTime(now - 2 * 3_600_000, now, 'en')).toBe('2 h');
    expect(relativeTime(now - 3 * 86_400_000, now, 'es')).toBe('3 d');
    const old = now - 8 * 86_400_000;
    expect(relativeTime(old, now, 'es')).toBe(new Date(old).toLocaleDateString('es', { day: 'numeric', month: 'short' }));
  });
});

describe('visibleComments', () => {
  it('hides deleted comments without visible replies and never returns deleted replies', () => {
    const items = [
      item({ id: 'A_1', deleted: true }),
      item({ id: 'A_2', deleted: true, replies: 2 }),
      item({ id: 'A_3', deleted: true, replies: 1 }),
      item({ id: 'A_4' }),
    ];
    const loaded: Record<string, CommentItem[]> = {
      A_3: [item({ id: 'B_1', parent: 'A_3', deleted: true })],
    };
    const out = visibleComments(items, (cid) => loaded[cid] ?? []);
    expect(out.map((c) => c.id)).toEqual(['A_2', 'A_3', 'A_4']);
  });
  it('keeps a deleted comment when a loaded reply is alive, even with a stale counter', () => {
    const items = [item({ id: 'A_1', deleted: true, replies: 0 })];
    const out = visibleComments(items, () => [item({ id: 'B_1', parent: 'A_1' })]);
    expect(out).toHaveLength(1);
  });
});

describe('deltas', () => {
  it('weighs a comment like a like', () => {
    expect(FEED_CONFIG.deltas.comment).toBe(3);
  });
});
