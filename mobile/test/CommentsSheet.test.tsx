import { act, fireEvent, screen } from '@testing-library/react-native';
import { BackHandler, StyleSheet, View } from 'react-native';
import { CommentsSheet, shouldCloseSheet } from '../src/components/CommentsSheet';
import { useToast } from '../src/components/Toast';
import { en as copy } from '../src/i18n/strings';
import { relativeTime, type CommentItem } from '../src/social/comments';
import type { ThreadApi } from '../src/social/CommentsProvider';
import { fakeChat, fakeReports, renderWithSettings as render } from './helpers';
import { unreachableButtons } from './a11y';
import { OverlayProbe, overlayOpen } from './OverlayProbe';

let mockThread: ThreadApi;
const mockClose = jest.fn();
let mockTarget: { appid: number; name: string } | null;
let mockCatalogCount: number | null = 0;
let mockSession: { uid: string; anonymous: boolean; verified: boolean } = { uid: 'me', anonymous: false, verified: true };
jest.mock('../src/social/CommentsProvider', () => ({
  ...jest.requireActual('../src/social/CommentsProvider'),
  useComments: () => ({ open: jest.fn(), close: mockClose, target: mockTarget, countFor: () => mockCatalogCount }),
  useCommentThread: () => mockThread,
}));
let mockReports: Record<string, any>;
jest.mock('../src/social/ReportsProvider', () => ({ ...jest.requireActual('../src/social/ReportsProvider'), useReports: () => mockReports }));
let mockChat: Record<string, any>;
jest.mock('../src/social/ChatProvider', () => ({ ...jest.requireActual('../src/social/ChatProvider'), useChat: () => mockChat }));
jest.mock('../src/auth/AuthProvider', () => ({ ...jest.requireActual('../src/auth/AuthProvider'), useReadySession: () => mockSession }));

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
  // Inside a View as in the app: right next to the notices, a modal view would hide them from screen readers.
  await render(<View><CommentsSheet /></View>);
  return mockThread;
};
const send = () => screen.getByLabelText(copy.send);
const input = () => screen.getByPlaceholderText(copy.addComment);
const disabled = (n: { props: Record<string, any> }) => !!(n.props.accessibilityState?.disabled ?? n.props['aria-disabled']);

const skipped = () => jest.fn((..._a: unknown[]) => Promise.resolve('skipped' as const));

beforeEach(() => { mockReports = { ...fakeReports, canReport: jest.fn(() => true), report: jest.fn(async () => true) }; mockChat = { ...fakeChat, requireAccount: () => true, setBlocked: jest.fn(async () => {}) }; mockClose.mockReset(); mockCatalogCount = 0; mockSession = { uid: 'me', anonymous: false, verified: true }; });

test('shows the title with the count and closes with the X and with a tap on the backdrop', async () => {
  await open({ count: 2, items: [item('a')] });
  expect(screen.getByText(copy.commentsTitle(2))).toBeTruthy();
  // The backdrop comes first, then the X in the header.
  const [backdrop, x] = screen.getAllByRole('button', { name: copy.close });
  await fireEvent.press(x);
  expect(mockClose).toHaveBeenCalledTimes(1);
  await fireEvent.press(backdrop);
  expect(mockClose).toHaveBeenCalledTimes(2);
});

test('the header shows the catalog number until the live count arrives', async () => {
  mockCatalogCount = 7;
  await open({ status: 'loading', count: 0 });
  expect(screen.getByText(copy.commentsTitle(7))).toBeTruthy();
  mockThread = thread({ status: 'error', count: 0 });
  await screen.rerender(<CommentsSheet />);
  expect(screen.getByText(copy.commentsTitle(7))).toBeTruthy();
  mockThread = thread({ status: 'ready', count: 9 });
  await screen.rerender(<CommentsSheet />);
  expect(screen.getByText(copy.commentsTitle(9))).toBeTruthy();
});

test('each comment and reply shows an avatar with the initial of its author', async () => {
  await open({ items: [item('a', { username: 'juan', replies: 1 })], repliesShown: () => true, repliesOf: () => [item('r1', { parent: 'a', username: 'bob' })] });
  expect(screen.getByText('J', { includeHiddenElements: true })).toBeTruthy();
  expect(screen.getByText('B', { includeHiddenElements: true })).toBeTruthy();
});

/** testIDs in drawing order (later ones are drawn on top of earlier siblings). */
function drawOrder(): { id: string; zIndex: number }[] {
  const out: { id: string; zIndex: number }[] = [];
  const walk = (n: unknown) => {
    if (n === null || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    const node = n as { props?: { testID?: string; style?: unknown }; children?: unknown };
    if (node.props?.testID) out.push({ id: node.props.testID, zIndex: StyleSheet.flatten(node.props.style as never)?.zIndex ?? 0 });
    walk(node.children ?? null);
  };
  walk(screen.toJSON());
  return out;
}

test('a toast fired while the sheet is open renders above the sheet', async () => {
  let toast: ReturnType<typeof useToast> | null = null;
  function Grab() { toast = useToast(); return null; }
  mockTarget = { appid: 7, name: 'Hades' };
  mockThread = thread({ post: jest.fn(() => { toast!.show(copy.commentTooSoon); return Promise.resolve('skipped' as const); }) as unknown as ThreadApi['post'] });
  await render(<><View><CommentsSheet /></View><Grab /></>);
  await fireEvent.changeText(input(), 'again');
  await fireEvent.press(send());
  expect(screen.getByText(copy.commentTooSoon)).toBeTruthy();
  // Same tree, no separate native window: the toast comes after the sheet and has the higher zIndex.
  const order = drawOrder();
  const sheet = order.findIndex((n) => n.id === 'comments-overlay');
  const shown = order.findIndex((n) => n.id === 'toast-wrap');
  expect(sheet).toBeGreaterThanOrEqual(0);
  expect(shown).toBeGreaterThan(sheet);
  expect(order[shown].zIndex).toBeGreaterThan(order[sheet].zIndex);
});

test('Android back closes the open sheet and is not handled once it is closed', async () => {
  const handlers: Array<() => boolean | null | undefined> = [];
  const removed: Array<() => boolean | null | undefined> = [];
  const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_e: string, fn: () => boolean) => {
    handlers.push(fn);
    return { remove: () => { removed.push(fn); } };
  }) as unknown as typeof BackHandler.addEventListener);
  try {
    await open({ items: [item('a')] });
    expect(handlers).toHaveLength(1);
    let handled: boolean | null | undefined;
    await act(async () => { handled = handlers[0](); });
    expect(handled).toBe(true);
    expect(mockClose).toHaveBeenCalledTimes(1);
    mockTarget = null;
    await screen.rerender(<CommentsSheet />);
    expect(removed).toEqual([handlers[0]]);
  } finally {
    spy.mockRestore();
  }
});

test('Reply without an account goes through the account gate and shows no banner', async () => {
  const post = skipped();
  await open({ items: [item('a')], canWrite: false, post: post as unknown as ThreadApi['post'] });
  await fireEvent.press(screen.getByLabelText(copy.reply));
  expect(post).toHaveBeenCalledWith('', 'a');
  expect(screen.queryByText(copy.replyingTo('ana'))).toBeNull();
});

test('Send stays disabled without an account', async () => {
  await open({ canWrite: false });
  await fireEvent.changeText(input(), 'hello');
  expect(disabled(send())).toBe(true);
});

test('signing out with the sheet open clears the draft and the reply banner', async () => {
  await open({ items: [item('a')] });
  await fireEvent.press(screen.getByLabelText(copy.reply));
  await fireEvent.changeText(input(), 'hello');
  mockSession = { uid: 'anon', anonymous: true, verified: false };
  mockThread = thread({ items: [item('a')], canWrite: false });
  await screen.rerender(<CommentsSheet />);
  expect(screen.queryByText(copy.replyingTo('ana'))).toBeNull();
  expect(input().props.value ?? '').toBe('');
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

test('the counter counts the text without surrounding spaces, as Send does', async () => {
  await open();
  await fireEvent.changeText(input(), `${'a'.repeat(500)}  `);
  expect(screen.getByText('500/500')).toBeTruthy();
  expect(disabled(send())).toBe(false);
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

test('with a screen reader every button of a comment can be reached, and your own can be deleted', async () => {
  await open({ items: [item('a', { uid: 'me' }), item('b')] });
  expect(unreachableButtons()).toEqual([]);
  const [mine, other] = screen.getAllByTestId('comment-content');
  expect(other.props.accessibilityActions).toBeUndefined();
  expect(mine.props.accessibilityActions).toEqual([{ name: 'delete', label: copy.deleteComment }]);
  await fireEvent(mine, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
  expect(screen.getByText(copy.deleteCommentConfirm)).toBeTruthy();
});

test('while the sheet is open a screen reader does not reach what is behind', async () => {
  await open();
  expect(screen.getByTestId('comments-overlay').props.accessibilityViewIsModal).toBe(true);
});

test('long press on someone else comment does not offer to delete it', async () => {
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

test('an open sheet counts as an open overlay, and closing it releases it', async () => {
  mockTarget = { appid: 7, name: 'Hades' };
  mockThread = thread();
  await render(<><OverlayProbe /><View><CommentsSheet /></View></>);
  expect(overlayOpen()).toBe(true);
  mockTarget = null;
  await screen.rerender(<><OverlayProbe /><View><CommentsSheet /></View></>);
  expect(overlayOpen()).toBe(false);
});

describe('reporting', () => {
  const report = async (reason: string) => {
    await fireEvent.press(screen.getByLabelText(copy.commentOptions));
    await fireEvent.press(screen.getByLabelText(copy.report));
    await fireEvent.press(screen.getByLabelText(reason));
    await act(async () => {});
  };

  test('the options of a comment report it with a reason and then offer to block its author', async () => {
    await open({ items: [item('A_1', { uid: 'A' })] });
    await report(copy.reportReasons.abuse);
    expect(mockReports.report).toHaveBeenCalledWith({ kind: 'comment', appid: 7, cid: 'A_1', rid: '', author: 'A', username: 'ana', text: 'text A_1' }, 'abuse');
    expect(screen.getByText(copy.reportThanks)).toBeTruthy();
    await fireEvent.press(screen.getByText(copy.chatBlock));
    expect(mockChat.setBlocked).toHaveBeenCalledWith('A_me', true);
    await act(async () => {});
    expect(screen.getByText(copy.userBlocked('ana'))).toBeTruthy();
  });

  test('a reply is reported under its comment', async () => {
    await open({ items: [item('me_1', { uid: 'me', replies: 1 })], repliesShown: () => true, repliesOf: () => [item('B_2', { uid: 'B', parent: 'me_1' })] });
    await fireEvent.press(screen.getAllByLabelText(copy.commentOptions)[1]);
    await fireEvent.press(screen.getByLabelText(copy.report));
    await fireEvent.press(screen.getByLabelText(copy.reportReasons.spam));
    expect(mockReports.report).toHaveBeenCalledWith(expect.objectContaining({ cid: 'me_1', rid: 'B_2', author: 'B' }), 'spam');
  });

  test('a failed report says so', async () => {
    mockReports.report = jest.fn(async () => false);
    await open({ items: [item('A_1', { uid: 'A' })] });
    await report(copy.reportReasons.other);
    expect(screen.getByText(copy.reportFailed)).toBeTruthy();
  });

  test('without an account the reasons never open, and Settings closes the sheet first', async () => {
    mockReports.canReport = jest.fn((leave: () => void) => { leave(); return false; });
    await open({ items: [item('A_1', { uid: 'A' })] });
    await fireEvent.press(screen.getByLabelText(copy.commentOptions));
    await fireEvent.press(screen.getByLabelText(copy.report));
    expect(screen.queryByLabelText(copy.reportReasons.spam)).toBeNull();
    expect(mockClose).toHaveBeenCalled();
  });

  test('your own comment only offers to delete it', async () => {
    await open({ items: [item('me_1', { uid: 'me' })] });
    await fireEvent.press(screen.getByLabelText(copy.commentOptions));
    expect(screen.queryByLabelText(copy.report)).toBeNull();
    expect(screen.getByText(copy.deleteCommentConfirm)).toBeTruthy();
  });

  test('what you reported and what blocked people wrote does not show, replies included', async () => {
    mockReports.hidden = (key: string) => key === 'c_7_A_1' || key === 'c_7_C_1_A_5';
    mockChat.hides = (uid: string) => uid === 'B';
    await open({
      items: [item('A_1', { uid: 'A' }), item('B_1', { uid: 'B' }), item('C_1', { uid: 'C', replies: 3 })],
      repliesShown: (id) => id === 'C_1', repliesOf: (id) => (id === 'C_1' ? [item('A_5', { uid: 'A', parent: 'C_1' }), item('B_2', { uid: 'B', parent: 'C_1' }), item('D_1', { uid: 'D', parent: 'C_1' })] : []),
    });
    expect(['A_1', 'B_1', 'C_1', 'A_5', 'B_2', 'D_1'].filter((id) => screen.queryByText(`text ${id}`) !== null)).toEqual(['C_1', 'D_1']);
  });

  test('three reports fold a comment for everyone until it is opened', async () => {
    await open({ items: [item('A_1', { uid: 'A', reports: 3 }), item('B_1', { uid: 'B', reports: 2 })] });
    expect(screen.queryByText('text A_1')).toBeNull();
    expect(screen.getByText('text B_1')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(copy.commentReported));
    expect(screen.getByText('text A_1')).toBeTruthy();
  });
});

test('offensive words are covered in comments and names', async () => {
  await open({ items: [item('A_1', { uid: 'A', username: 'el_subnormal', text: 'vaya subnormal' })] });
  expect(screen.getByText('vaya ••••')).toBeTruthy();
  expect(screen.getByText('@el_••••')).toBeTruthy();
});
