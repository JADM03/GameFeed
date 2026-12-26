import { groupReports, reportFromDoc, targetKey, type CommentReport, type MessageReport, type Report } from '../src/social/reports';

const comment: CommentReport = { kind: 'comment', appid: 7, cid: 'A_1', rid: '', author: 'A', username: 'ana', text: 'hi' };
const message: MessageReport = { kind: 'message', chatId: 'A_B', mid: 'A_3', author: 'A', username: 'ana', text: 'yo' };
const ts = (ms: number) => ({ toMillis: () => ms });

test('each target has its own key, like the ids the rules expect', () => {
  expect(targetKey(comment)).toBe('c_7_A_1');
  expect(targetKey({ ...comment, rid: 'C_2' })).toBe('c_7_A_1_C_2');
  expect(targetKey(message)).toBe('m_A_B_A_3');
});

test('reads both kinds of document and drops malformed ones', () => {
  const base = { reason: 'spam', by: 'B', createdAt: ts(5) };
  expect(reportFromDoc('x', { ...comment, ...base })).toEqual({ id: 'x', target: comment, reason: 'spam', createdAt: 5 });
  expect(reportFromDoc('y', { ...message, ...base })).toEqual({ id: 'y', target: message, reason: 'spam', createdAt: 5 });
  for (const bad of [null, {}, { ...comment, ...base, text: 3 }, { ...comment, ...base, reason: 'x' }, { ...comment, ...base, appid: 'a' }, { ...message, ...base, mid: undefined }, { ...comment, ...base, createdAt: null }]) {
    expect(reportFromDoc('z', bad)).toBeNull();
  }
});

test('groups the reports of one target, the most reported first and then the newest', () => {
  const r = (id: string, target: Report['target'], reason: Report['reason'], createdAt: number): Report => ({ id, target, reason, createdAt });
  const out = groupReports([r('1', message, 'spam', 90), r('2', comment, 'abuse', 50), r('3', comment, 'abuse', 40), r('4', { ...comment, cid: 'A_9' }, 'name', 95)]);
  expect(out.map((g) => [g.key, g.ids, g.reasons, g.last])).toEqual([
    ['c_7_A_1', ['2', '3'], [{ reason: 'abuse', count: 2 }], 50],
    ['c_7_A_9', ['4'], [{ reason: 'name', count: 1 }], 95],
    ['m_A_B_A_3', ['1'], [{ reason: 'spam', count: 1 }], 90],
  ]);
});
