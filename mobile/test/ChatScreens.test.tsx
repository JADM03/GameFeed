import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import ChatInbox from '../app/chats/index';
import NewChat from '../app/chats/new';
import Conversation from '../app/chats/[id]';
import { GameCard } from '../src/components/GameCard';
import { en as copy } from '../src/i18n/strings';
import { chatIdFor, MAX_MESSAGE, type ChatMessage, type ChatSummary } from '../src/social/chat';
import { relativeTime } from '../src/social/comments';
import { fakeChat, fakeReports, game, renderWithSettings as render } from './helpers';

const mockPush = jest.fn();
const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: mockBack, replace: mockReplace, canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
}));

let mockChat: Record<string, any>;
let mockConv: Record<string, any>;
jest.mock('../src/social/chatContext', () => ({
  ...jest.requireActual('../src/social/chatContext'),
  useChat: () => mockChat,
}));
jest.mock('../src/social/useConversation', () => ({
  useConversation: () => mockConv,
}));
jest.mock('../src/auth/AuthProvider', () => ({ ...jest.requireActual('../src/auth/AuthProvider'), useReadySession: () => ({ uid: 'me', anonymous: false, verified: true }) }));
let mockCatalog: Record<string, any>;
let mockReports: Record<string, any>;
jest.mock('../src/social/ReportsProvider', () => ({ ...jest.requireActual('../src/social/ReportsProvider'), useReports: () => mockReports }));
jest.mock('../src/data/CatalogDataProvider', () => ({ ...jest.requireActual('../src/data/CatalogDataProvider'), useCatalog: () => mockCatalog }));

const NOW = Date.now();
const IMG = 'https://shared.akamai.steamstatic.com/a.jpg';
const names: Record<string, string> = { ana: 'ana', zed: 'zed' };
const summary = (other: string, over: Partial<ChatSummary> = {}): ChatSummary => ({
  id: chatIdFor('me', other), other, lastText: 'hola', lastKind: 'text', lastFrom: other, lastAt: NOW - 5 * 60_000, readAt: NOW, seq: 0, ...over,
});
const msg = (id: string, over: Partial<ChatMessage> = {}): ChatMessage => ({ id, from: 'ana', kind: 'text', text: `t ${id}`, game: null, createdAt: NOW - 60_000, ...over });

beforeEach(() => {
  mockReports = { ...fakeReports, canReport: jest.fn(() => true), report: jest.fn(async () => true) };
  mockPush.mockReset(); mockBack.mockReset(); mockReplace.mockReset(); mockParams = {};
  mockChat = {
    ...fakeChat, canChat: true, nameOf: (uid: string) => names[uid] ?? null,
    findUser: jest.fn(async (n: string) => (n === 'ana' ? { uid: 'ana', username: 'ana' } : null)),
    sendGame: jest.fn(async () => true), setBlocked: jest.fn(async () => {}),
  };
  mockConv = { messages: [], ready: true, error: false, hasOlder: false, loadOlder: jest.fn(), reload: jest.fn(), send: jest.fn(async (_t: string, ok?: () => void) => { ok?.(); return 'sent'; }), retry: jest.fn() };
  mockCatalog = {
    status: 'ready', retry: jest.fn(),
    data: { catalog: { games: [game({ appid: 7, name: 'Hades', headerImage: IMG, genres: ['Action'] })] }, prices: { currency: 'USD', prices: { '7': { initial: 2000, final: 2000, discountPercent: 0, formatted: '$20.00' } } } },
  };
});

describe('inbox', () => {
  test('rows show @name, preview, game preview, relative time and the unread dot', async () => {
    mockChat.inbox = [
      summary('ana', { lastAt: NOW - 5 * 60_000, readAt: 0 }),
      summary('zed', { lastKind: 'game', lastText: 'Hades', lastFrom: 'me' }),
    ];
    await render(<ChatInbox />);
    expect(screen.getByText('@ana')).toBeTruthy();
    expect(screen.getByText('hola')).toBeTruthy();
    expect(screen.getByText(copy.chatGamePreview('Hades'))).toBeTruthy();
    expect(screen.getAllByText(relativeTime(NOW - 5 * 60_000, Date.now(), 'en')).length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('chat-unread-dot')).toHaveLength(1);
    await fireEvent.press(screen.getByLabelText(`@ana, ${copy.chatUnreadLabel}`));
    expect(mockPush).toHaveBeenCalledWith(`/chats/${chatIdFor('me', 'ana')}`);
    expect(screen.getByLabelText('@zed')).toBeTruthy();
  });

  test('empty inbox shows the message and the new-message button', async () => {
    await render(<ChatInbox />);
    expect(screen.getByText(copy.chatEmpty)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(copy.chatNew));
    expect(mockPush).toHaveBeenCalledWith('/chats/new');
  });
  test('before the first load there is no empty message', async () => {
    mockChat.inboxReady = false;
    await render(<ChatInbox />);
    expect(screen.queryByText(copy.chatEmpty)).toBeNull();
    expect(screen.queryByText(copy.chatLoadError)).toBeNull();
  });

  test('a load error says so instead of the empty message, and offers Retry', async () => {
    mockChat.inboxReady = false;
    mockChat.inboxError = true;
    mockChat.retryInbox = jest.fn();
    await render(<ChatInbox />);
    expect(screen.getByText(copy.chatLoadError)).toBeTruthy();
    expect(screen.queryByText(copy.chatEmpty)).toBeNull();
    await fireEvent.press(screen.getByLabelText(copy.retry));
    expect(mockChat.retryInbox).toHaveBeenCalledTimes(1);
  });

  test('an error after loading keeps the conversations on screen, with Retry', async () => {
    mockChat.inbox = [summary('ana')];
    mockChat.inboxError = true;
    await render(<ChatInbox />);
    expect(screen.getByText('@ana')).toBeTruthy();
    expect(screen.getByLabelText(copy.retry)).toBeTruthy();
  });
});

describe('new message', () => {
  const type = async (t: string) => { await fireEvent.changeText(screen.getByPlaceholderText(copy.chatSearchPlaceholder), t); };

  test('an existing name is shown and opens the conversation', async () => {
    await render(<NewChat />);
    await type('@ana');
    await waitFor(() => expect(screen.getByLabelText('@ana')).toBeTruthy());
    expect(mockChat.findUser).toHaveBeenCalledWith('ana');
    await fireEvent.press(screen.getByLabelText('@ana'));
    expect(mockPush).toHaveBeenCalledWith(`/chats/${chatIdFor('me', 'ana')}`);
  });

  test('yourself or nobody shows the notice and offers nothing', async () => {
    await render(<NewChat />);
    await type('ghost');
    await waitFor(() => expect(screen.getByText(copy.chatNoUser)).toBeTruthy());
    expect(screen.queryByLabelText('@ghost')).toBeNull();
    mockChat.findUser = jest.fn(async () => null); // yourself: findUser never returns you
    await type('me');
    await waitFor(() => expect(screen.getByText(copy.chatNoUser)).toBeTruthy());
    expect(mockPush).not.toHaveBeenCalled();
  });

  test('with a pending game it is sent on choosing the person, then goes back with a toast', async () => {
    mockParams = { game: '7' };
    await render(<NewChat />);
    await type('ana');
    await waitFor(() => expect(screen.getByLabelText('@ana')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('@ana'));
    await waitFor(() => expect(mockBack).toHaveBeenCalled());
    expect(mockChat.sendGame).toHaveBeenCalledWith(chatIdFor('me', 'ana'), { appid: 7, name: 'Hades', image: IMG }, ['Action']);
    expect(mockPush).not.toHaveBeenCalled();
    expect(screen.getByText(copy.chatSentTo('ana'))).toBeTruthy();
  });

  test('a failed game send opens the conversation and says so', async () => {
    mockParams = { game: '7' };
    mockChat.sendGame = jest.fn(async () => false);
    await render(<NewChat />);
    await type('ana');
    await waitFor(() => expect(screen.getByLabelText('@ana')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('@ana'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(`/chats/${chatIdFor('me', 'ana')}`));
    expect(screen.getByText(copy.chatSendFailed)).toBeTruthy();
    expect(mockBack).not.toHaveBeenCalled();
  });

  test('without an account it explains and leaves, and never searches', async () => {
    mockChat.canChat = false;
    mockChat.requireAccount = jest.fn(() => false);
    await render(<NewChat />);
    expect(mockChat.requireAccount).toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
    await fireEvent.changeText(screen.getByPlaceholderText(copy.chatSearchPlaceholder), 'ana');
    await new Promise((r) => setTimeout(r, 500));
    expect(mockChat.findUser).not.toHaveBeenCalled();
  });

  test('a game without an https image is not sent', async () => {
    mockParams = { game: '999' };
    await render(<NewChat />);
    await type('ana');
    await waitFor(() => expect(screen.getByLabelText('@ana')).toBeTruthy());
    await fireEvent.press(screen.getByLabelText('@ana'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(mockChat.sendGame).not.toHaveBeenCalled();
    expect(screen.getByText(copy.chatSendFailed)).toBeTruthy();
  });
});

describe('conversation', () => {
  const id = chatIdFor('me', 'ana');
  const open = async () => { mockParams = { id }; await render(<Conversation />); };
  const input = () => screen.getByPlaceholderText(copy.chatInput);
  const sendBtn = () => screen.getByLabelText(copy.chatSend);
  const disabled = (n: { props: Record<string, any> }) => !!(n.props.accessibilityState?.disabled ?? n.props['aria-disabled']);

  test('header shows the other name; own bubbles and theirs have their own side', async () => {
    mockConv.messages = [msg('ana_1'), msg('me_1', { from: 'me' })];
    await open();
    expect(screen.getByText('@ana')).toBeTruthy();
    expect(screen.getAllByTestId('bubble-theirs')).toHaveLength(1);
    expect(screen.getAllByTestId('bubble-mine')).toHaveLength(1);
    expect(screen.getByText('t me_1')).toBeTruthy();
  });

  test('the counter shows from 900 characters and send is off with only spaces', async () => {
    await open();
    expect(disabled(sendBtn())).toBe(true);
    await fireEvent.changeText(input(), '   ');
    expect(disabled(sendBtn())).toBe(true);
    await fireEvent.changeText(input(), 'a'.repeat(899));
    expect(screen.queryByText(`899/${MAX_MESSAGE}`)).toBeNull();
    await fireEvent.changeText(input(), 'a'.repeat(900));
    expect(screen.getByText(`900/${MAX_MESSAGE}`)).toBeTruthy();
  });

  test('a double tap on Send sends once and clears the field', async () => {
    let finish!: (v: string) => void;
    mockConv.send = jest.fn((_t: string, ok?: () => void) => { ok?.(); return new Promise((r) => { finish = r as (v: string) => void; }); });
    await open();
    await fireEvent.changeText(input(), 'hi');
    await fireEvent.press(sendBtn());
    await fireEvent.press(sendBtn());
    expect(mockConv.send).toHaveBeenCalledTimes(1);
    expect(input().props.value).toBe('');
    await act(async () => { finish('sent'); });
  });

  test('Send is off while a message is on its way, and on again once it settles', async () => {
    let finish!: (v: string) => void;
    mockConv.send = jest.fn((_t: string, ok?: () => void) => { ok?.(); return new Promise((r) => { finish = r as (v: string) => void; }); });
    await open();
    await fireEvent.changeText(input(), 'hi');
    await fireEvent.press(sendBtn());
    await fireEvent.changeText(input(), 'next one');
    expect(disabled(sendBtn())).toBe(true);
    await act(async () => { finish('sent'); });
    expect(disabled(sendBtn())).toBe(false);
  });

  test('a failed send leaves the field empty: the failed bubble carries the text', async () => {
    mockConv.send = jest.fn(async (_t: string, ok?: () => void) => { ok?.(); return 'failed'; });
    await open();
    await fireEvent.changeText(input(), 'hello');
    await fireEvent.press(sendBtn());
    await waitFor(() => expect(mockConv.send).toHaveBeenCalled());
    expect(input().props.value).toBe('');
  });

  test('a skipped send keeps the draft', async () => {
    mockConv.send = jest.fn(async () => 'skipped');
    await open();
    await fireEvent.changeText(input(), 'hello');
    await fireEvent.press(sendBtn());
    await waitFor(() => expect(mockConv.send).toHaveBeenCalled());
    expect(input().props.value).toBe('hello');
  });

  test.each([[chatIdFor('x', 'y')], ['garbage'], ['a_b_me']])('a chat that is not mine (%s) shows not found and never looks up names', async (bad) => {
    mockChat.nameOf = jest.fn(() => null);
    mockParams = { id: bad };
    await render(<Conversation />);
    expect(screen.getByText(copy.chatNotFound)).toBeTruthy();
    expect(screen.queryByPlaceholderText(copy.chatInput)).toBeNull();
    await fireEvent.press(screen.getByLabelText(copy.chatTitle));
    expect(mockReplace).toHaveBeenLastCalledWith('/chats');
    expect(mockChat.nameOf).not.toHaveBeenCalled();
  });

  test('an anonymous deep link explains and goes back', async () => {
    mockChat.canChat = false;
    mockChat.requireAccount = jest.fn(() => false);
    await open();
    expect(mockChat.requireAccount).toHaveBeenCalled();
    expect(mockBack).toHaveBeenCalled();
    expect(screen.getByText(copy.chatNotFound)).toBeTruthy();
  });

  test('a load error talks about messages and offers Retry', async () => {
    mockConv.ready = false;
    mockConv.error = true;
    await open();
    expect(screen.getByText(copy.chatLoadError)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(copy.retry));
    expect(mockConv.reload).toHaveBeenCalledTimes(1);
  });

  test('failed messages offer Retry and sending ones say so', async () => {
    mockConv.messages = [msg('me_1', { from: 'me', status: 'failed' }), msg('me_2', { from: 'me', status: 'sending' })];
    await open();
    expect(screen.getByText(copy.chatSending)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(copy.chatRetry));
    expect(mockConv.retry).toHaveBeenCalledWith('me_1');
  });

  test('a game card opens the game sheet', async () => {
    mockConv.messages = [msg('ana_1', { kind: 'game', text: '', game: { appid: 7, name: 'Hades', image: IMG } })];
    await open();
    expect(screen.getByText('$20.00')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Hades'));
    expect(mockPush).toHaveBeenCalledWith('/game/7');
  });

  test('loads older messages when the oldest is reached', async () => {
    mockConv.messages = [msg('ana_1')];
    mockConv.hasOlder = true;
    await open();
    await fireEvent(screen.getByTestId('chat-list'), 'endReached');
    expect(mockConv.loadOlder).toHaveBeenCalled();
  });

  test('an empty conversation shows a hint with the other name', async () => {
    await open();
    expect(screen.getByText(copy.chatStart('ana'))).toBeTruthy();
  });

  test('the hint is gone once there is a message', async () => {
    mockConv.messages = [msg('ana_1')];
    await open();
    expect(screen.queryByText(copy.chatStart('ana'))).toBeNull();
  });

  test('the menu blocks, and a blocked chat swaps the field for the notice and Unblock', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText(copy.chatMenu));
    await fireEvent.press(screen.getByLabelText(copy.chatBlock));
    expect(mockChat.setBlocked).toHaveBeenCalledWith(id, true);
    mockChat.blocked = () => true;
    await screen.rerender(<Conversation />);
    expect(screen.getByText(copy.chatYouBlocked('ana'))).toBeTruthy();
    expect(screen.queryByPlaceholderText(copy.chatInput)).toBeNull();
    await fireEvent.press(screen.getByLabelText(copy.chatUnblock));
    expect(mockChat.setBlocked).toHaveBeenCalledWith(id, false);
  });
});

describe('reporting and covering messages', () => {
  const id = chatIdFor('me', 'ana');
  const open = async () => { mockParams = { id }; await render(<Conversation />); };
  const hold = (text: string) => act(async () => { fireEvent(screen.getByText(text), 'longPress'); });

  test('holding a message of the other person reports it and offers to block', async () => {
    mockChat.requireAccount = () => true;
    mockConv.messages = [msg('ana_1'), msg('me_1', { from: 'me' })];
    await open();
    await hold('t me_1');
    expect(screen.queryByLabelText(copy.reportReasons.spam)).toBeNull();
    await hold('t ana_1');
    await fireEvent.press(screen.getByLabelText(copy.reportReasons.spam));
    await act(async () => {});
    expect(mockReports.report).toHaveBeenCalledWith({ kind: 'message', chatId: id, mid: 'ana_1', author: 'ana', username: 'ana', text: 't ana_1' }, 'spam');
    await fireEvent.press(screen.getByText(copy.chatBlock));
    expect(mockChat.setBlocked).toHaveBeenCalledWith(id, true);
  });
  test('screen readers get the same action', async () => {
    mockConv.messages = [msg('ana_1')];
    await open();
    const bubble = screen.getByTestId('bubble-theirs');
    expect(bubble.props.accessibilityActions).toEqual([{ name: 'report', label: copy.report }]);
    await act(async () => { bubble.props.onAccessibilityAction({ nativeEvent: { actionName: 'report' } }); });
    expect(screen.getByLabelText(copy.reportReasons.spam)).toBeTruthy();
  });
  test('a reported message does not show', async () => {
    mockReports.hidden = (key: string) => key === `m_${id}_ana_1`;
    mockConv.messages = [msg('ana_1'), msg('ana_2')];
    await open();
    expect(screen.queryByText('t ana_1')).toBeNull();
    expect(screen.getByText('t ana_2')).toBeTruthy();
  });
  test('the conversation menu explains how to report', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText(copy.chatMenu));
    await fireEvent.press(screen.getByLabelText(copy.report));
    expect(screen.getByText(copy.chatReportHint)).toBeTruthy();
  });
  test('offensive words are covered in messages, the inbox and names', async () => {
    names.bad = 'subnormal';
    try {
      mockConv.messages = [msg('ana_1', { text: 'eres un subnormal' })];
      await open();
      expect(screen.getByText('eres un ••••')).toBeTruthy();
      mockChat.inbox = [summary('bad', { lastText: 'vaya subnormal' })];
      await render(<ChatInbox />);
      expect(screen.getByText('vaya ••••')).toBeTruthy();
      expect(screen.getByText('@••••')).toBeTruthy();
    } finally { delete names.bad; }
  });
});

test('GameCard shows the name and opens the game', async () => {
  await render(<GameCard game={{ appid: 8, name: 'Celeste', image: IMG }} />);
  await fireEvent.press(screen.getByLabelText('Celeste'));
  expect(mockPush).toHaveBeenCalledWith('/game/8');
});

test.each(['https://example.com/a.jpg', 'https://steamstatic.com.example.com/a.jpg', 'http://shared.akamai.steamstatic.com/a.jpg'])(
  'GameCard never loads an image from outside Steam (%s)', async (image) => {
    await render(<GameCard game={{ appid: 8, name: 'Celeste', image }} />);
    expect(screen.getByLabelText('Celeste')).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).not.toContain(image);
  },
);

test('GameCard shows an image from Steam', async () => {
  await render(<GameCard game={{ appid: 8, name: 'Celeste', image: IMG }} />);
  expect(JSON.stringify(screen.toJSON())).toContain(IMG);
});

describe('someone who deleted the account', () => {
  beforeEach(() => { mockChat.gone = (uid: string) => uid === 'nadie'; });

  test('the inbox says so, and that the last message is gone', async () => {
    mockChat.inbox = [summary('nadie', { lastText: '' })];
    await render(<ChatInbox />);
    expect(screen.getByText(copy.chatAccountDeleted)).toBeTruthy();
    expect(screen.getByText(copy.chatMessageDeleted)).toBeTruthy();
  });

  test('the conversation keeps your messages and has no field to write', async () => {
    mockParams = { id: chatIdFor('me', 'nadie') };
    mockConv.messages = [msg('me_1', { from: 'me', text: 'lo mío' })];
    await render(<Conversation />);
    expect(screen.getByText(copy.chatAccountDeleted)).toBeTruthy();
    expect(screen.getByText('lo mío')).toBeTruthy();
    expect(screen.getByText(copy.chatAccountDeletedHint)).toBeTruthy();
    expect(screen.queryByPlaceholderText(copy.chatInput)).toBeNull();
  });
});
