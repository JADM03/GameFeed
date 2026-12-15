import { FEED_CONFIG } from '../src/feed/config';
import {
  CHAT_PAGE, MAX_MESSAGE, MESSAGE_GAP_MS, READ_THROTTLE_MS,
  chatIdFor, isChatMember, isUnread, otherMember, validMessageText, type ChatSummary,
} from '../src/social/chat';

describe('chat ids', () => {
  it('orders the two uids', () => {
    expect(chatIdFor('b', 'a')).toBe('a_b');
    expect(chatIdFor('a', 'b')).toBe('a_b');
  });
  it('finds the other member', () => {
    expect(otherMember('a_b', 'a')).toBe('b');
    expect(otherMember('a_b', 'b')).toBe('a');
  });
});

describe('validMessageText', () => {
  it('trims before counting', () => {
    expect(validMessageText('  ')).toBe(false);
    expect(validMessageText('')).toBe(false);
    expect(validMessageText('x'.repeat(1000))).toBe(true);
    expect(validMessageText('x'.repeat(1001))).toBe(false);
    expect(validMessageText(`  ${'x'.repeat(1000)}  `)).toBe(true);
  });
});

describe('isUnread', () => {
  const c: ChatSummary = { id: 'a_b', other: 'b', lastText: 'hi', lastKind: 'text', lastFrom: 'b', lastAt: 10, readAt: 5, seq: 0 };
  it('is unread when the other wrote after my read mark', () => {
    expect(isUnread(c, 'a')).toBe(true);
    expect(isUnread({ ...c, readAt: 10 }, 'a')).toBe(false);
  });
  it('never counts my own message', () => {
    expect(isUnread({ ...c, lastFrom: 'a' }, 'a')).toBe(false);
  });
});

describe('constants and signal', () => {
  it('has the agreed values', () => {
    expect([MAX_MESSAGE, MESSAGE_GAP_MS, CHAT_PAGE, READ_THROTTLE_MS]).toEqual([1000, 1000, 30, 5000]);
    expect(FEED_CONFIG.deltas.share).toBe(3);
  });
});

test('isChatMember needs exactly two parts and my uid', () => {
  expect(isChatMember('a_b', 'a')).toBe(true);
  expect(isChatMember('a_b', 'b')).toBe(true);
  expect(isChatMember('a_b', 'c')).toBe(false);
  expect(isChatMember('a_b_c', 'a')).toBe(false);
  expect(isChatMember('a', 'a')).toBe(false);
  expect(isChatMember('_a', 'a')).toBe(false);
  expect(isChatMember('a_b', '')).toBe(false);
});
