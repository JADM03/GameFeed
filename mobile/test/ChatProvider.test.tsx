import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { ProfileProvider, useProfile } from '../src/feed/ProfileProvider';
import type { ChatMessage, ChatSummary, SharedGame } from '../src/social/chat';
import { useChat } from '../src/social/chatContext';
import { ChatProvider } from '../src/social/ChatProvider';
import { useConversation } from '../src/social/useConversation';
import { fakeAppState, fakeChatRemote, memoryStore, type FakeChatRemote } from './helpers';

const mockPush = jest.fn();
const mockShow = jest.fn();
let mockSession: { uid: string; anonymous: boolean; verified: boolean } | null;
let mockIdentity: { status: 'none' | 'loading' | 'ready'; username: string | null };

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../src/components/Toast', () => ({ useToast: () => ({ show: mockShow }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useReadySession: () => mockSession, useAccountDeleted: () => {} }));
const mockRequireUsername = jest.fn(async () => mockIdentity.username);
jest.mock('../src/social/IdentityProvider', () => ({ useIdentity: () => ({ ...mockIdentity, requireUsername: mockRequireUsername }) }));
jest.mock('../src/settings/SettingsProvider', () => ({
  useCopy: () => jest.requireActual('../src/i18n/strings').en,
}));

const NOW = Date.parse('2026-12-15T12:00:00Z');
let clockNow = NOW;
const CHAT = 'u1_u2';
const QUEST: SharedGame = { appid: 5, name: 'Quest', image: 'https://cdn.example/5.jpg' };

const msg = (id: string, from: string, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id, from, kind: 'text', text: `text ${id}`, game: null, createdAt: NOW - 60_000, ...over,
});
const summary = (id: string, over: Partial<ChatSummary> = {}): ChatSummary => ({
  id, other: id.replace('u1', '').replace('_', ''), lastText: 'hi', lastKind: 'text', lastFrom: 'u2', lastAt: NOW - 1000, readAt: 0, seq: 0, ...over,
});

const settle = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });

function use(chatId: string | null) {
  return { chat: useChat(), convo: useConversation(chatId), profile: useProfile() };
}

async function mount(remote: FakeChatRemote, chatId: string | null = CHAT, now: () => number = () => clockNow) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ProfileProvider store={memoryStore()}>
      <ChatProvider remote={remote} now={now}>{children}</ChatProvider>
    </ProfileProvider>
  );
  const hook = await renderHook((p: { chatId: string | null }) => use(p.chatId), { wrapper, initialProps: { chatId } });
  await settle();
  return hook;
}

const ids = (list: ChatMessage[]) => list.map((m) => m.id);
const sends = (r: FakeChatRemote) => r.calls.filter((c) => c.startsWith('send:'));
const count = (r: FakeChatRemote, prefix: string) => r.calls.filter((c) => c.startsWith(prefix)).length;

let appState: ReturnType<typeof fakeAppState>;

beforeEach(() => {
  jest.clearAllMocks();
  clockNow = NOW;
  mockSession = { uid: 'u1', anonymous: false, verified: true };
  mockIdentity = { status: 'ready', username: 'juan' };
  appState = fakeAppState();
});

afterEach(() => {
  appState.restore();
  jest.useRealTimers();
});

describe('account', () => {
  test('anonymous: cannot chat, the inbox is not watched, requireAccount shows the notice with Settings', async () => {
    mockSession = { uid: 'a1', anonymous: true, verified: false };
    mockIdentity = { status: 'none', username: null };
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    expect(result.current.chat.canChat).toBe(false);
    expect(remote.calls).toEqual([]);
    let ok: boolean | undefined;
    await act(async () => { ok = result.current.chat.requireAccount(); });
    expect(ok).toBe(false);
    expect(mockShow).toHaveBeenCalledWith('Create an account to chat', { label: 'Settings', onPress: expect.any(Function) });
    await act(async () => { mockShow.mock.calls[0][1].onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/settings');
    let outcome: unknown;
    await act(async () => { outcome = await result.current.convo.send('hello'); });
    expect(outcome).toBe('skipped');
    expect(remote.calls).toEqual([]);
  });

  test('an unverified account is treated like an anonymous one: no listeners, notice to verify', async () => {
    mockSession = { uid: 'u1', anonymous: false, verified: false };
    mockIdentity = { status: 'none', username: null };
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    expect(result.current.chat.canChat).toBe(false);
    expect(remote.calls).toEqual([]);
    let ok: boolean | undefined;
    await act(async () => { ok = result.current.chat.requireAccount(); });
    expect(ok).toBe(false);
    expect(mockShow).toHaveBeenCalledWith('Verify your email to chat', { label: 'Settings', onPress: expect.any(Function) });
    expect(remote.calls).toEqual([]);
  });

  test('with an account: can chat and requireAccount passes without a notice', async () => {
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    expect(result.current.chat.canChat).toBe(true);
    expect(result.current.chat.requireAccount()).toBe(true);
    expect(mockShow).not.toHaveBeenCalled();
  });
  test('an account without a username cannot chat; requireAccount asks for the name instead', async () => {
    mockIdentity = { status: 'ready', username: null };
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    expect(result.current.chat.canChat).toBe(false);
    expect(remote.calls).toEqual([]);
    let ok: boolean | undefined;
    await act(async () => { ok = result.current.chat.requireAccount(); });
    expect(ok).toBe(false);
    expect(mockRequireUsername).toHaveBeenCalledTimes(1);
    expect(mockShow).not.toHaveBeenCalled();
    let outcome: unknown;
    await act(async () => { outcome = await result.current.convo.send('hello'); });
    expect(outcome).toBe('skipped');
    expect(remote.calls).toEqual([]);
  });
});

describe('inbox', () => {
  test('comes from the listener; unread only with a chat from the other person not read yet', async () => {
    const remote = fakeChatRemote();
    const { result } = await mount(remote, null);
    expect(remote.calls).toEqual(['watchInbox:u1']);
    await act(async () => {
      remote.emitInbox('u1', [summary('u1_u2', { lastFrom: 'u1' }), summary('u1_u3', { readAt: NOW })]);
    });
    expect(result.current.chat.inbox.map((c) => c.id)).toEqual(['u1_u2', 'u1_u3']);
    expect(result.current.chat.unread).toBe(false);
    await act(async () => { remote.emitInbox('u1', [summary('u1_u3', { lastAt: NOW + 1000, readAt: NOW })]); });
    expect(result.current.chat.unread).toBe(true);
  });

  test('is not ready before the first load; a listener error is reported until a load arrives', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const remote = fakeChatRemote();
    const { result } = await mount(remote, null);
    expect(result.current.chat.inboxReady).toBe(false);
    expect(result.current.chat.inboxError).toBe(false);
    await act(async () => { remote.failInbox('u1'); });
    expect(result.current.chat.inboxReady).toBe(false);
    expect(result.current.chat.inboxError).toBe(true);
    await act(async () => { appState.emit('background'); });
    await act(async () => { appState.emit('active'); });
    await act(async () => { remote.emitInbox('u1', [summary(CHAT)]); });
    expect(result.current.chat.inboxReady).toBe(true);
    expect(result.current.chat.inboxError).toBe(false);
    (console.warn as jest.Mock).mockRestore();
  });

  test('retryInbox listens again after an error', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const remote = fakeChatRemote();
    const { result } = await mount(remote, null);
    await act(async () => { remote.failInbox('u1'); });
    expect(count(remote, 'watchInbox:')).toBe(1);
    await act(async () => { result.current.chat.retryInbox(); });
    expect(count(remote, 'watchInbox:')).toBe(2);
    expect(result.current.chat.inboxError).toBe(false);
    await act(async () => { remote.emitInbox('u1', [summary(CHAT)]); });
    expect(result.current.chat.inbox.map((c) => c.id)).toEqual([CHAT]);
    warn.mockRestore();
  });

  test('reload listens to the open conversation again and keeps what it had', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2')]); });
    await act(async () => { remote.failMessages(CHAT); });
    expect(result.current.convo.error).toBe(true);
    await act(async () => { result.current.convo.reload(); });
    expect(count(remote, 'watchMessages:')).toBe(2);
    expect(result.current.convo.error).toBe(false);
    expect(ids(result.current.convo.messages)).toEqual(['u2_1']);
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2', { createdAt: NOW })]); });
    expect(ids(result.current.convo.messages)).toEqual(['u2_1', 'u2_2']);
    warn.mockRestore();
  });

  test('a failed profileName read is asked again next time', async () => {
    const remote = fakeChatRemote({ names: { u2: 'ana' } });
    remote.fail.add('profileName');
    const { result } = await mount(remote, null);
    expect(result.current.chat.nameOf('u2')).toBeNull();
    await settle();
    expect(result.current.chat.nameOf('u2')).toBeNull();
    await settle();
    expect(result.current.chat.nameOf('u2')).toBe('ana');
    expect(count(remote, 'profileName')).toBe(2);
  });

  test('nameOf asks profileName once per uid and session', async () => {
    const remote = fakeChatRemote({ names: { u2: 'ana' } });
    const { result } = await mount(remote, null);
    expect(result.current.chat.nameOf('u2')).toBeNull();
    expect(result.current.chat.nameOf('u2')).toBeNull();
    await settle();
    expect(result.current.chat.nameOf('u2')).toBe('ana');
    expect(result.current.chat.nameOf('u9')).toBeNull();
    await settle();
    expect(result.current.chat.nameOf('u9')).toBeNull();
    await settle();
    expect(remote.calls.filter((c) => c.startsWith('profileName'))).toEqual(['profileName:u2', 'profileName:u9']);
  });

  test('findUser checks the name format, never returns you and asks the remote only for a valid name', async () => {
    const remote = fakeChatRemote();
    remote.users = { ana: 'u2', juan: 'u1' };
    const { result } = await mount(remote, null);
    await expect(result.current.chat.findUser('a')).resolves.toBeNull();
    await expect(result.current.chat.findUser('ana/x')).resolves.toBeNull();
    expect(count(remote, 'findUser')).toBe(0);
    await expect(result.current.chat.findUser(' @Ana ')).resolves.toEqual({ uid: 'u2', username: 'ana' });
    await expect(result.current.chat.findUser('juan')).resolves.toBeNull();
    expect(remote.calls.filter((c) => c.startsWith('findUser'))).toEqual(['findUser:ana', 'findUser:juan']);
  });
});

describe('send', () => {
  test('only spaces is skipped', async () => {
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    let outcome: unknown;
    await act(async () => { outcome = await result.current.convo.send('   '); });
    expect(outcome).toBe('skipped');
    expect(sends(remote)).toEqual([]);
    expect(result.current.convo.messages).toEqual([]);
  });

  test('two sends at once write a single message', async () => {
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    let a: Promise<unknown> = Promise.resolve();
    let b: Promise<unknown> = Promise.resolve();
    await act(async () => {
      a = result.current.convo.send('hello');
      b = result.current.convo.send('hello');
    });
    await settle();
    await expect(a).resolves.toBe('sent');
    await expect(b).resolves.toBe('skipped');
    expect(sends(remote)).toEqual(['send:u1_u2:u1_1:hello']);
  });

  test('shows the message as sending at once, then as sent; the listener copy replaces it', async () => {
    const remote = fakeChatRemote();
    remote.hold.add('send');
    const { result } = await mount(remote);
    const accepted = jest.fn();
    let p: Promise<unknown> = Promise.resolve();
    await act(async () => { p = result.current.convo.send('  hello  ', accepted); });
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(result.current.convo.messages).toEqual([
      { id: 'u1_1', from: 'u1', kind: 'text', text: 'hello', game: null, createdAt: NOW, status: 'sending' },
    ]);
    await settle();
    await act(async () => { remote.release('send'); });
    await settle();
    await expect(p).resolves.toBe('sent');
    expect(result.current.convo.messages).toEqual([{ id: 'u1_1', from: 'u1', kind: 'text', text: 'hello', game: null, createdAt: NOW }]);
    await act(async () => { remote.emitMessages(CHAT, [msg('u1_1', 'u1', { text: 'hello', createdAt: NOW + 50 })]); });
    expect(result.current.convo.messages).toEqual([msg('u1_1', 'u1', { text: 'hello', createdAt: NOW + 50 })]);
  });

  test('a refused send the listener showed and then took back ends as failed with Retry and keeps its text', async () => {
    const remote = fakeChatRemote();
    remote.hold.add('send');
    const { result } = await mount(remote);
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2')]); });
    let p: Promise<unknown> = Promise.resolve();
    await act(async () => { p = result.current.convo.send('hello'); });
    await settle();
    // Firestore applies the batch locally first, then takes it back when the server refuses it.
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u1_1', 'u1', { text: 'hello', createdAt: NOW })]); });
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2')]); });
    await act(async () => { remote.refuse('send', 'permission-denied'); });
    await settle();
    await expect(p).resolves.toBe('failed');
    expect(result.current.convo.messages.map((m) => [m.id, m.text, m.status])).toEqual([
      ['u2_1', 'text u2_1', undefined],
      ['u1_1', 'hello', 'failed'],
    ]);
  });

  test('a failure leaves the message as failed with a toast; retry sends it again', async () => {
    const remote = fakeChatRemote();
    remote.fail.add('send');
    const { result } = await mount(remote);
    let outcome: unknown;
    await act(async () => { outcome = await result.current.convo.send('hello'); });
    await settle();
    expect(outcome).toBe('failed');
    expect(result.current.convo.messages.map((m) => [m.id, m.status])).toEqual([['u1_1', 'failed']]);
    expect(mockShow).toHaveBeenCalledWith("Couldn't send the message");
    clockNow += 2000;
    remote.hold.add('send');
    await act(async () => { result.current.convo.retry('u1_1'); });
    expect(result.current.convo.messages[0].status).toBe('sending');
    await act(async () => { remote.release('send'); });
    await settle();
    expect(sends(remote)).toEqual(['send:u1_u2:u1_1:hello', 'send:u1_u2:u1_1:hello']);
    expect(result.current.convo.messages.map((m) => [m.id, m.status])).toEqual([['u1_1', undefined]]);
  });

  test('an answer lost after the write: the retry finds the message on the server and marks it sent; the next send waits out the gap', async () => {
    jest.useFakeTimers({ now: NOW });
    const remote = fakeChatRemote();
    remote.failAfterWrite.add('send');
    const { result } = await mount(remote, CHAT, () => Date.now());
    await act(async () => { await result.current.convo.send('hello'); });
    expect(result.current.convo.messages.map((m) => [m.id, m.status])).toEqual([['u1_1', 'failed']]);
    await act(async () => { result.current.convo.retry('u1_1'); });
    await settle();
    // The gap counts from the lost attempt too.
    expect(sends(remote)).toEqual(['send:u1_u2:u1_1:hello']);
    await act(async () => { jest.advanceTimersByTime(1000); });
    await settle();
    expect(sends(remote)).toEqual(['send:u1_u2:u1_1:hello', 'send:u1_u2:u1_1:hello']);
    expect(result.current.convo.messages.map((m) => [m.id, m.status])).toEqual([['u1_1', undefined]]);
    expect(remote.written[CHAT]).toEqual({ u1_1: 'hello' });
    expect(mockShow).toHaveBeenCalledTimes(1);
    let p: Promise<unknown> = Promise.resolve();
    await act(async () => { p = result.current.convo.send('two'); });
    await settle();
    expect(sends(remote)).toHaveLength(2);
    await act(async () => { jest.advanceTimersByTime(1000); });
    await settle();
    await expect(p).resolves.toBe('sent');
    expect(remote.written[CHAT]).toEqual({ u1_1: 'hello', u1_2: 'two' });
  });

  test('the next n comes from chatSeq the first time and then grows in memory; after a failure it is read again', async () => {
    const remote = fakeChatRemote({ seq: { [CHAT]: { u1: 4, u2: 9 } } });
    const { result } = await mount(remote);
    await act(async () => { await result.current.convo.send('one'); });
    clockNow += 2000;
    await act(async () => { await result.current.convo.send('two'); });
    expect(count(remote, 'chatSeq')).toBe(1);
    clockNow += 2000;
    remote.fail.add('send');
    await act(async () => { await result.current.convo.send('three'); });
    clockNow += 2000;
    // A new message while one is failed goes out with a fresh number; the failed one keeps none.
    await act(async () => { await result.current.convo.send('four'); });
    const failed = result.current.convo.messages.find((m) => m.text === 'three');
    expect(failed?.status).toBe('failed');
    expect(failed?.id.startsWith('u1_')).toBe(false);
    clockNow += 2000;
    await act(async () => { result.current.convo.retry(failed?.id ?? ''); });
    await settle();
    expect(sends(remote)).toEqual([
      'send:u1_u2:u1_5:one', 'send:u1_u2:u1_6:two', 'send:u1_u2:u1_7:three', 'send:u1_u2:u1_7:four', 'send:u1_u2:u1_8:three',
    ]);
    expect(result.current.convo.messages.map((m) => [m.text, m.id, m.status])).toEqual([
      ['one', 'u1_5', undefined], ['two', 'u1_6', undefined], ['three', 'u1_8', undefined], ['four', 'u1_7', undefined],
    ]);
    expect(remote.written[CHAT]).toEqual({ u1_5: 'one', u1_6: 'two', u1_7: 'four', u1_8: 'three' });
  });

  test('two failed messages retried in reverse order both end sent with distinct ids', async () => {
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    remote.fail.add('send');
    await act(async () => { await result.current.convo.send('first'); });
    clockNow += 2000;
    remote.fail.add('send');
    await act(async () => { await result.current.convo.send('second'); });
    const failedIds = () => result.current.convo.messages.filter((m) => m.status === 'failed').map((m) => m.id);
    expect(failedIds()).toHaveLength(2);
    expect(new Set(failedIds()).size).toBe(2);
    const [first, second] = failedIds();
    clockNow += 2000;
    await act(async () => { result.current.convo.retry(second); });
    await settle();
    clockNow += 2000;
    await act(async () => { result.current.convo.retry(first); });
    await settle();
    expect(result.current.convo.messages.map((m) => [m.text, m.id, m.status])).toEqual([
      ['first', 'u1_2', undefined], ['second', 'u1_1', undefined],
    ]);
    expect(remote.written[CHAT]).toEqual({ u1_1: 'second', u1_2: 'first' });
  });

  test('closing the conversation right after a send that then fails, and opening it again, lets the next send go out', async () => {
    const remote = fakeChatRemote();
    remote.hold.add('send');
    const { result, rerender } = await mount(remote);
    await act(async () => { void result.current.convo.send('lost'); });
    await settle();
    await rerender({ chatId: null });
    await act(async () => { remote.refuse('send'); });
    await settle();
    await rerender({ chatId: CHAT });
    await settle();
    expect(result.current.convo.messages).toEqual([]);
    remote.hold.clear();
    clockNow += 2000;
    let outcome: unknown;
    await act(async () => { outcome = await result.current.convo.send('next'); });
    expect(outcome).toBe('sent');
    expect(remote.written[CHAT]).toEqual({ u1_1: 'next' });
  });

  test('a number gone stale behind the client: the send is refused, the next one and the retry go out', async () => {
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    await act(async () => { await result.current.convo.send('one'); });
    // Another installation sent two messages meanwhile.
    remote.seq[CHAT].u1 = 3;
    remote.written[CHAT].u1_2 = 'elsewhere';
    remote.written[CHAT].u1_3 = 'elsewhere';
    clockNow += 2000;
    let outcome: unknown;
    await act(async () => { outcome = await result.current.convo.send('two'); });
    expect(outcome).toBe('failed');
    clockNow += 2000;
    await act(async () => { outcome = await result.current.convo.send('three'); });
    expect(outcome).toBe('sent');
    clockNow += 2000;
    const failed = result.current.convo.messages.find((m) => m.status === 'failed');
    await act(async () => { result.current.convo.retry(failed?.id ?? ''); });
    await settle();
    expect(result.current.convo.messages.map((m) => [m.text, m.id, m.status])).toEqual([
      ['one', 'u1_1', undefined], ['two', 'u1_5', undefined], ['three', 'u1_4', undefined],
    ]);
    expect(sends(remote)).toEqual([
      'send:u1_u2:u1_1:one', 'send:u1_u2:u1_2:two', 'send:u1_u2:u1_4:three', 'send:u1_u2:u1_2:two', 'send:u1_u2:u1_5:two',
    ]);
  });

  test('waits out the gap between two messages of the same chat before writing the next one', async () => {
    jest.useFakeTimers({ now: NOW });
    const remote = fakeChatRemote();
    const { result } = await mount(remote, CHAT, () => Date.now());
    await act(async () => { await result.current.convo.send('one'); });
    let p: Promise<unknown> = Promise.resolve();
    await act(async () => { p = result.current.convo.send('two'); });
    await settle();
    expect(sends(remote)).toEqual(['send:u1_u2:u1_1:one']);
    expect(result.current.convo.messages[1].status).toBe('sending');
    await act(async () => { jest.advanceTimersByTime(1000); });
    await settle();
    await expect(p).resolves.toBe('sent');
    expect(sends(remote)).toEqual(['send:u1_u2:u1_1:one', 'send:u1_u2:u1_2:two']);
  });
});

describe('conversation', () => {
  test('listens to the last messages, oldest first, and loads older ones', async () => {
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    expect(result.current.convo.ready).toBe(false);
    const page = Array.from({ length: 30 }, (_, i) => msg(`u2_${i + 11}`, 'u2', { createdAt: NOW - 100_000 + i }));
    await act(async () => { remote.emitMessages(CHAT, page); });
    expect(result.current.convo.ready).toBe(true);
    expect(result.current.convo.hasOlder).toBe(true);
    remote.olderMessages = async () => [msg('u2_10', 'u2', { createdAt: NOW - 200_000 })];
    await act(async () => { result.current.convo.loadOlder(); });
    await settle();
    expect(ids(result.current.convo.messages).slice(0, 2)).toEqual(['u2_10', 'u2_11']);
    expect(result.current.convo.messages).toHaveLength(31);
    expect(result.current.convo.hasOlder).toBe(false);
  });
});

describe('mark read', () => {
  test('opening marks read once the chat exists; an empty conversation does not', async () => {
    const remote = fakeChatRemote();
    const { result, rerender } = await mount(remote, 'u1_u3');
    await act(async () => { remote.emitMessages('u1_u3', []); });
    expect(result.current.convo.ready).toBe(true);
    expect(count(remote, 'markRead')).toBe(0);
    await rerender({ chatId: CHAT });
    await settle();
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2')]); });
    await settle();
    expect(remote.calls.filter((c) => c.startsWith('markRead'))).toEqual(['markRead:u1_u2:u1']);
  });

  test('new messages from the other person mark read at most once every 5 s', async () => {
    jest.useFakeTimers({ now: NOW });
    const remote = fakeChatRemote();
    await mount(remote, CHAT, () => Date.now());
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2')]); });
    await settle();
    expect(count(remote, 'markRead')).toBe(1);
    await act(async () => { jest.advanceTimersByTime(1000); remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2')]); });
    await act(async () => { jest.advanceTimersByTime(1000); remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2'), msg('u2_3', 'u2')]); });
    await settle();
    expect(count(remote, 'markRead')).toBe(1);
    await act(async () => { jest.advanceTimersByTime(2999); });
    expect(count(remote, 'markRead')).toBe(1);
    await act(async () => { jest.advanceTimersByTime(1); });
    await settle();
    expect(count(remote, 'markRead')).toBe(2);
    // My own message does not need a read mark.
    await act(async () => { jest.advanceTimersByTime(10_000); remote.emitMessages(CHAT, [msg('u2_3', 'u2'), msg('u1_1', 'u1')]); });
    await settle();
    expect(count(remote, 'markRead')).toBe(2);
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_3', 'u2'), msg('u1_1', 'u1'), msg('u2_4', 'u2')]); });
    await settle();
    expect(count(remote, 'markRead')).toBe(3);
  });
  test('opening a chat the inbox already shows as read does not mark it again', async () => {
    const remote = fakeChatRemote();
    const { rerender } = await mount(remote, null);
    await act(async () => {
      remote.emitInbox('u1', [summary(CHAT, { lastAt: NOW - 60_000, readAt: NOW - 1000 }), summary('u1_u3', { lastAt: NOW - 60_000, readAt: 0 })]);
    });
    await rerender({ chatId: CHAT });
    await settle();
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2')]); });
    await settle();
    expect(count(remote, 'markRead')).toBe(0);
    // A message the inbox did not know about yet still marks it.
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2', { createdAt: NOW })]); });
    await settle();
    expect(count(remote, 'markRead')).toBe(1);
    await rerender({ chatId: 'u1_u3' });
    await settle();
    await act(async () => { remote.emitMessages('u1_u3', [msg('u3_1', 'u3')]); });
    await settle();
    expect(remote.calls.filter((c) => c.startsWith('markRead'))).toEqual(['markRead:u1_u2:u1', 'markRead:u1_u3:u1']);
  });

  test('leaving the conversation sends a delayed read mark at once', async () => {
    jest.useFakeTimers({ now: NOW });
    const remote = fakeChatRemote();
    const { unmount } = await mount(remote, CHAT, () => Date.now());
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2')]); });
    await settle();
    expect(count(remote, 'markRead')).toBe(1);
    await act(async () => { jest.advanceTimersByTime(2000); remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2')]); });
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(count(remote, 'markRead')).toBe(1);
    await act(async () => { unmount(); });
    await settle();
    expect(count(remote, 'markRead')).toBe(2);
    await act(async () => { jest.advanceTimersByTime(10_000); });
    expect(count(remote, 'markRead')).toBe(2);
  });

  test('changing to another chat sends the delayed read mark of the previous one at once', async () => {
    jest.useFakeTimers({ now: NOW });
    const remote = fakeChatRemote();
    const { rerender } = await mount(remote, CHAT, () => Date.now());
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2')]); });
    await act(async () => { jest.advanceTimersByTime(2000); remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2')]); });
    await settle();
    expect(remote.calls.filter((c) => c.startsWith('markRead'))).toEqual(['markRead:u1_u2:u1']);
    await rerender({ chatId: 'u1_u3' });
    await settle();
    expect(remote.calls.filter((c) => c.startsWith('markRead'))).toEqual(['markRead:u1_u2:u1', 'markRead:u1_u2:u1']);
    await act(async () => { jest.advanceTimersByTime(10_000); });
    expect(count(remote, 'markRead')).toBe(2);
  });

  test('a delayed read mark is not sent for another session', async () => {
    jest.useFakeTimers({ now: NOW });
    const remote = fakeChatRemote();
    const { rerender } = await mount(remote, CHAT, () => Date.now());
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2')]); });
    await act(async () => { jest.advanceTimersByTime(2000); remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2')]); });
    await settle();
    mockSession = { uid: 'a2', anonymous: true, verified: false };
    mockIdentity = { status: 'none', username: null };
    await rerender({ chatId: CHAT });
    await settle();
    await act(async () => { jest.advanceTimersByTime(10_000); });
    expect(count(remote, 'markRead')).toBe(1);
  });
});

describe('foreground', () => {
  test('a delayed read mark cut short by the background is sent when the conversation comes back', async () => {
    jest.useFakeTimers({ now: NOW });
    const remote = fakeChatRemote();
    await mount(remote, CHAT, () => Date.now());
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2')]); });
    await settle();
    expect(count(remote, 'markRead')).toBe(1);
    await act(async () => { jest.advanceTimersByTime(1000); remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2')]); });
    await act(async () => { appState.emit('background'); });
    await act(async () => { jest.advanceTimersByTime(10_000); });
    expect(count(remote, 'markRead')).toBe(1);
    await act(async () => { appState.emit('active'); });
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2')]); });
    await settle();
    expect(count(remote, 'markRead')).toBe(2);
  });

  test("'inactive' (app switcher, Control Center) keeps the listeners", async () => {
    const remote = fakeChatRemote();
    await mount(remote);
    await act(async () => { appState.emit('inactive'); });
    expect(remote.inboxListeners.size).toBe(1);
    expect(remote.messageListeners.size).toBe(1);
    expect(remote.calls.filter((c) => c.startsWith('unwatch'))).toEqual([]);
  });

  test('the background cuts the listeners; coming back resumes them without duplicating messages', async () => {
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2')]); });
    expect(remote.inboxListeners.size).toBe(1);
    expect(remote.messageListeners.size).toBe(1);
    await act(async () => { appState.emit('background'); });
    expect(remote.inboxListeners.size).toBe(0);
    expect(remote.messageListeners.size).toBe(0);
    expect(ids(result.current.convo.messages)).toEqual(['u2_1', 'u2_2']);
    await act(async () => { appState.emit('active'); });
    expect(remote.inboxListeners.size).toBe(1);
    expect(remote.messageListeners.size).toBe(1);
    await act(async () => { remote.emitMessages(CHAT, [msg('u2_1', 'u2'), msg('u2_2', 'u2'), msg('u2_3', 'u2', { createdAt: NOW })]); });
    expect(ids(result.current.convo.messages)).toEqual(['u2_1', 'u2_2', 'u2_3']);
  });
});

describe('session', () => {
  test('signing out cuts the listeners and empties the inbox and the messages', async () => {
    const remote = fakeChatRemote();
    const { result, rerender } = await mount(remote);
    await act(async () => {
      remote.emitInbox('u1', [summary(CHAT)]);
      remote.emitMessages(CHAT, [msg('u2_1', 'u2')]);
    });
    expect(result.current.chat.inbox).toHaveLength(1);
    expect(result.current.convo.messages).toHaveLength(1);
    mockSession = { uid: 'a2', anonymous: true, verified: false };
    mockIdentity = { status: 'none', username: null };
    await rerender({ chatId: CHAT });
    await settle();
    expect(remote.inboxListeners.size).toBe(0);
    expect(remote.messageListeners.size).toBe(0);
    expect(result.current.chat.inbox).toEqual([]);
    expect(result.current.chat.canChat).toBe(false);
    expect(result.current.convo.messages).toEqual([]);
  });
});

describe('sendGame', () => {
  test('sends the game, shares the n with the conversation and records share once per game and session', async () => {
    const remote = fakeChatRemote();
    const { result } = await mount(remote);
    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.chat.sendGame(CHAT, QUEST, ['RPG']); });
    expect(ok).toBe(true);
    clockNow += 2000;
    await act(async () => { await result.current.convo.send('look'); });
    clockNow += 2000;
    await act(async () => { ok = await result.current.chat.sendGame(CHAT, QUEST, ['RPG']); });
    expect(ok).toBe(true);
    expect(sends(remote)).toEqual(['send:u1_u2:u1_1:game:5', 'send:u1_u2:u1_2:look', 'send:u1_u2:u1_3:game:5']);
    expect(count(remote, 'chatSeq')).toBe(1);
    expect(result.current.profile.profile.weights).toEqual({ RPG: 3 });
  });

  test('a failure resolves false without a toast, and the next one goes out with the number read again', async () => {
    const remote = fakeChatRemote();
    remote.fail.add('send');
    const { result } = await mount(remote);
    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.chat.sendGame(CHAT, QUEST, ['RPG']); });
    expect(ok).toBe(false);
    expect(mockShow).not.toHaveBeenCalled();
    expect(result.current.profile.profile.weights).toEqual({});
    clockNow += 2000;
    await act(async () => { ok = await result.current.chat.sendGame(CHAT, QUEST, ['RPG']); });
    expect(ok).toBe(true);
    expect(sends(remote)).toEqual(['send:u1_u2:u1_1:game:5', 'send:u1_u2:u1_1:game:5']);
  });
});

describe('block', () => {
  test('reads the state once and only writes when it changes', async () => {
    const remote = fakeChatRemote();
    const { result } = await mount(remote, null);
    expect(result.current.chat.blocked(CHAT)).toBe(false);
    await settle();
    await act(async () => { await result.current.chat.setBlocked(CHAT, true); });
    expect(result.current.chat.blocked(CHAT)).toBe(true);
    await act(async () => { await result.current.chat.setBlocked(CHAT, true); });
    await act(async () => { await result.current.chat.setBlocked(CHAT, false); });
    expect(result.current.chat.blocked(CHAT)).toBe(false);
    expect(remote.calls.filter((c) => /^(isBlocked|block|unblock):/.test(c))).toEqual([
      'isBlocked:u1:u2', 'block:u1:u2', 'unblock:u1:u2',
    ]);
  });
});

describe('hides', () => {
  test('reads the people you blocked once and answers for each of them', async () => {
    const remote = fakeChatRemote();
    remote.blocks.add('u1>u2');
    const { result } = await mount(remote, null);
    expect(count(remote, 'blockedUsers:')).toBe(0);
    await act(async () => { result.current.chat.hides('u2'); result.current.chat.hides('u3'); });
    await settle();
    expect([result.current.chat.hides('u2'), result.current.chat.hides('u3')]).toEqual([true, false]);
    await act(async () => { await result.current.chat.setBlocked('u1_u3', true); });
    expect(result.current.chat.hides('u3')).toBe(true);
    await act(async () => { await result.current.chat.setBlocked(CHAT, false); });
    expect(result.current.chat.hides('u2')).toBe(false);
    expect(count(remote, 'blockedUsers:')).toBe(1);
  });
  test('without an account nobody is hidden and nothing is read', async () => {
    mockSession = { uid: 'u1', anonymous: true, verified: false };
    const remote = fakeChatRemote();
    const { result } = await mount(remote, null);
    expect(result.current.chat.hides('u2')).toBe(false);
    expect(count(remote, 'blockedUsers:')).toBe(0);
  });
});

test('gone tells an account that no longer exists from a name still being read', async () => {
  const remote = fakeChatRemote();
  remote.names = { u2: 'ana' };
  const { result } = await mount(remote);
  expect(result.current.chat.gone('u2')).toBe(false);
  expect(result.current.chat.gone('u9')).toBe(false);
  await settle();
  expect(result.current.chat.gone('u2')).toBe(false);
  expect(result.current.chat.gone('u9')).toBe(true);
});
