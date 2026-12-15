import { act, fireEvent, screen } from '@testing-library/react-native';
import { CommentsSheet, shouldCloseSheet } from '../src/components/CommentsSheet';
import { en as copy } from '../src/i18n/strings';
import { relativeTime, type CommentItem } from '../src/social/comments';
import type { ThreadApi } from '../src/social/CommentsProvider';
import { renderWithSettings as render } from './helpers';

let mockThread: ThreadApi;
const mockClose = jest.fn();
let mockTarget: { appid: number; name: string } | null;
jest.mock('../src/social/CommentsProvider', () => ({
  ...jest.requireActual('../src/social/CommentsProvider'),
  useComments: () => ({ open: jest.fn(), close: mockClose, target: mockTarget, countFor: () => 0 }),
  useCommentThread: () => mockThread,
}));
jest.mock('../src/auth/AuthProvider', () => ({ ...jest.requireActual('../src/auth/AuthProvider'), useReadySession: () => ({ uid: 'me', anonymous: false }) }));

const NOW = Date.now();
const item = (id: string, over: Partial<CommentItem> = {}): CommentItem => ({
  id, parent: null, uid: 'other', username: 'ana', text: `text ${id}`, createdAt: NOW - 5 * 60_000, likes: 0, replies: 0, deleted: false, ...over,
});

function thread(over: Partial<ThreadApi> = {}): ThreadApi {
  return {
    status: 'ready', count: 0, items: [], repliesOf: () => [], repliesShown: () => false, hasMore: false, hasMoreReplies: () => false,
    loadMore: jest.fn(), retry: jest.fn(), toggleReplies: jest.fn(), loadMoreReplies: jest.fn(), canWrite: true, posting: false,
    post: jest.fn((_t: string, _p: string | null, accepted?: () => void) => { accepted?.(); return Promise.resolve('posted' as const); }), remove: jest.fn(), isLiked: () => false, toggleLike: jest.fn(), ...over,
  };
}
const open = async (over: Partial<ThreadApi> = {}) => {
  mockTarget = { appid: 7, name: 'Hades' };
  mockThread = thread(over);
  await render(<CommentsSheet />);
  return mockThread;
};
const send = () => screen.getByLabelText(copy.send);
const input = () => screen.getByPlaceholderText(copy.addComment);
const disabled = (n: { props: Record<string, any> }) => !!(n.props.accessibilityState?.disabled ?? n.props['aria-disabled']);

beforeEach(() => { mockClose.mockReset(); });

test('shows the title with the count and closes with the X', async () => {
  await open({ count: 2, items: [item('a')] });
  expect(screen.getByText(copy.commentsTitle(2))).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: copy.close }));
  expect(mockClose).toHaveBeenCalled();
});

test('shows nothing while no game is targeted', async () => {
  mockTarget = null;
  mockThread = thread();
  await render(<CommentsSheet />);
  expect(screen.queryByPlaceholderText(copy.addComment)).toBeNull();
});

test('loading, empty and error states', async () => {
  await open({ status: 'loading' });
  expect(screen.queryByText(copy.commentsEmpty)).toBeNull();
  expect(disabled(send())).toBe(true);
  mockThread = thread({ status: 'ready' });
  await screen.rerender(<CommentsSheet />);
  expect(screen.getByText(copy.commentsEmpty)).toBeTruthy();
  const t = thread({ status: 'error' });
  mockThread = t;
  await screen.rerender(<CommentsSheet />);
  expect(screen.getByText(copy.commentsError)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(copy.retry));
  expect(t.retry).toHaveBeenCalled();
});

test('a comment shows name, time, text, heart count, Reply and the replies link', async () => {
  const c = item('a', { likes: 1234, replies: 3 });
  await open({ items: [c] });
  expect(screen.getByText('@ana')).toBeTruthy();
  expect(screen.getByText(relativeTime(c.createdAt, Date.now(), 'en'))).toBeTruthy();
  expect(screen.getByText('text a')).toBeTruthy();
  expect(screen.getByText('1.2K')).toBeTruthy();
  expect(screen.getByLabelText(copy.reply)).toBeTruthy();
  expect(screen.getByText(copy.viewReplies(3))).toBeTruthy();
});

test('heart toggles the like of that comment', async () => {
  const t = await open({ items: [item('a')] });
  await fireEvent.press(screen.getByLabelText(copy.like));
  expect(t.toggleLike).toHaveBeenCalledWith('a', null);
});

test('a deleted comment with replies shows the placeholder without name or heart', async () => {
  await open({ items: [item('a', { deleted: true, text: '', replies: 2 })] });
  expect(screen.getByText(copy.commentDeleted)).toBeTruthy();
  expect(screen.queryByText('@ana')).toBeNull();
  expect(screen.queryByLabelText(copy.like)).toBeNull();
  expect(screen.getByText(copy.viewReplies(2))).toBeTruthy();
});

test('view replies toggles them; shown replies list with a hide link and a more link', async () => {
  const c = item('a', { replies: 3 });
  const t = await open({ items: [c], repliesShown: () => true, repliesOf: () => [item('r1', { parent: 'a', username: 'bob' })], hasMoreReplies: () => true });
  expect(screen.getByText('@bob')).toBeTruthy();
  await fireEvent.press(screen.getByText(copy.hideReplies));
  expect(t.toggleReplies).toHaveBeenCalledWith('a');
  await fireEvent.press(screen.getByText(copy.viewReplies(2)));
  expect(t.loadMoreReplies).toHaveBeenCalledWith('a');
});

test('Reply shows the banner, sends with that parent, and a reply is liked with its parent', async () => {
  const t = await open({ items: [item('a')] });
  await fireEvent.press(screen.getByLabelText(copy.reply));
  expect(screen.getByText(copy.replyingTo('ana'))).toBeTruthy();
  await fireEvent.changeText(input(), 'hello');
  await fireEvent.press(send());
  expect(t.post).toHaveBeenCalledWith('hello', 'a', expect.any(Function));
  expect(t.toggleReplies).toHaveBeenCalledWith('a');
  expect(screen.queryByText(copy.replyingTo('ana'))).toBeNull();
  expect((input().props.value ?? '')).toBe('');
});

test('replying when the replies are already shown does not toggle them', async () => {
  const t = await open({ items: [item('a')], repliesShown: () => true });
  await fireEvent.press(screen.getByLabelText(copy.reply));
  await fireEvent.changeText(input(), 'hi');
  await fireEvent.press(send());
  expect(t.post).toHaveBeenCalledWith('hi', 'a', expect.any(Function));
  expect(t.toggleReplies).not.toHaveBeenCalled();
});

test('the X on the banner cancels the reply', async () => {
  const t = await open({ items: [item('a')] });
  await fireEvent.press(screen.getByLabelText(copy.reply));
  await fireEvent.press(screen.getByLabelText(copy.cancel));
  expect(screen.queryByText(copy.replyingTo('ana'))).toBeNull();
  await fireEvent.changeText(input(), 'top');
  await fireEvent.press(send());
  expect(t.post).toHaveBeenCalledWith('top', null, expect.any(Function));
});

test('Send is disabled for empty, blank, over-long text and while posting', async () => {
  await open();
  expect(disabled(send())).toBe(true);
  await fireEvent.changeText(input(), '  \n ');
  expect(disabled(send())).toBe(true);
  await fireEvent.changeText(input(), 'a'.repeat(500));
  expect(disabled(send())).toBe(false);
  await fireEvent.changeText(input(), 'a'.repeat(501));
  expect(disabled(send())).toBe(true);
  mockThread = thread({ posting: true });
  await fireEvent.changeText(input(), 'ok');
  await screen.rerender(<CommentsSheet />);
  expect(disabled(send())).toBe(true);
});

test('the counter shows from 450 characters', async () => {
  await open();
  await fireEvent.changeText(input(), 'a'.repeat(449));
  expect(screen.queryByText(/\/500/)).toBeNull();
  await fireEvent.changeText(input(), 'a'.repeat(450));
  expect(screen.getByText('450/500')).toBeTruthy();
});

test('pending items offer no Reply, heart or delete', async () => {
  const t = await open({ items: [item('pending:1', { uid: 'me' })] });
  expect(screen.queryByLabelText(copy.reply)).toBeNull();
  expect(screen.queryByLabelText(copy.like)).toBeNull();
  await act(async () => { fireEvent(screen.getByText('text pending:1'), 'longPress'); });
  expect(screen.queryByText(copy.deleteCommentConfirm)).toBeNull();
  expect(t.remove).not.toHaveBeenCalled();
});

test('long press on your own comment asks to delete and confirming removes it', async () => {
  const t = await open({ items: [item('a', { uid: 'me' })] });
  await act(async () => { fireEvent(screen.getByText('text a'), 'longPress'); });
  expect(screen.getByText(copy.deleteCommentConfirm)).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(copy.deleteComment));
  expect(t.remove).toHaveBeenCalledWith('a', null);
});

test('long press on someone else comment does nothing', async () => {
  await open({ items: [item('a')] });
  await act(async () => { fireEvent(screen.getByText('text a'), 'longPress'); });
  expect(screen.queryByText(copy.deleteCommentConfirm)).toBeNull();
});

test('reaching the end loads more only when there is more', async () => {
  const t = await open({ items: [item('a')], hasMore: true });
  await fireEvent(screen.getByTestId('comments-list'), 'endReached');
  expect(t.loadMore).toHaveBeenCalled();
  const t2 = thread({ items: [item('a')], hasMore: false });
  mockThread = t2;
  await screen.rerender(<CommentsSheet />);
  await fireEvent(screen.getByTestId('comments-list'), 'endReached');
  expect(t2.loadMore).not.toHaveBeenCalled();
});

const skipped = () => jest.fn((..._a: unknown[]) => Promise.resolve('skipped' as const));

test('a skipped post (username cancelled, too soon...) keeps the draft, the reply target and the replies closed', async () => {
  const t = await open({ items: [item('a')], post: skipped() as unknown as ThreadApi['post'] });
  await fireEvent.press(screen.getByLabelText(copy.reply));
  await fireEvent.changeText(input(), 'hello');
  await fireEvent.press(send());
  expect(input().props.value).toBe('hello');
  expect(screen.getByText(copy.replyingTo('ana'))).toBeTruthy();
  expect(t.toggleReplies).not.toHaveBeenCalled();
});

test('a failed post puts the text and the reply target back', async () => {
  const post = jest.fn((_t: string, _p: string | null, accepted?: () => void) => { accepted?.(); return Promise.resolve('failed' as const); });
  await open({ items: [item('a')], post });
  await fireEvent.press(screen.getByLabelText(copy.reply));
  await fireEvent.changeText(input(), 'hello');
  await fireEvent.press(send());
  expect(input().props.value).toBe('hello');
  expect(screen.getByText(copy.replyingTo('ana'))).toBeTruthy();
});

test('a failed post does not overwrite what was typed meanwhile', async () => {
  let fail: () => void = () => {};
  const post = jest.fn((_t: string, _p: string | null, accepted?: () => void) => {
    accepted?.();
    return new Promise<'failed'>((r) => { fail = () => r('failed'); });
  });
  await open({ post });
  await fireEvent.changeText(input(), 'first');
  await fireEvent.press(send());
  await fireEvent.changeText(input(), 'second');
  await act(async () => { fail(); });
  expect(input().props.value).toBe('second');
});

test('a successful post clears the draft', async () => {
  await open();
  await fireEvent.changeText(input(), 'hello');
  await fireEvent.press(send());
  expect(input().props.value).toBe('');
});

test('focusing the field without an account triggers the account gate and keeps the draft empty', async () => {
  const post = skipped();
  await open({ canWrite: false, post: post as unknown as ThreadApi['post'] });
  await fireEvent(input(), 'focus');
  expect(post).toHaveBeenCalledWith('', null);
  expect(input().props.value ?? '').toBe('');
});

test('focusing the field with an account does not trigger the gate', async () => {
  const t = await open();
  await fireEvent(input(), 'focus');
  expect(t.post).not.toHaveBeenCalled();
});

test('the drag handle is there and closes only past 80 px or with downward speed', async () => {
  await open();
  expect(screen.getByTestId('comments-handle').props.accessibilityLabel).toBe(copy.close);
  expect(shouldCloseSheet(81, 0)).toBe(true);
  expect(shouldCloseSheet(80, 0.4)).toBe(false);
  expect(shouldCloseSheet(10, 0.6)).toBe(true);
  expect(shouldCloseSheet(-50, -2)).toBe(false);
});
