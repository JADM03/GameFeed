import { useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { accountGate, isFullAccount } from '../auth/account';
import { useReadySession } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';
import { useProfile } from '../feed/ProfileProvider';
import { useCopy } from '../settings/SettingsProvider';
import {
  CHAT_PAGE, MESSAGE_GAP_MS, READ_THROTTLE_MS, chatIdFor, isUnread, otherMember, validMessageText,
  type ChatMessage, type ChatSummary, type SharedGame,
} from './chat';
import { firestoreChatRemote, type ChatRemote, type OutgoingMessage } from './chatRemote';
import { useIdentity } from './IdentityProvider';
import { normalizeUsername, usernameProblem } from './username';

export interface ChatApi {
  /** Registered accounts with a username only. */
  canChat: boolean;
  /** The most recent conversations, newest first (live while the app is in the foreground). */
  inbox: ChatSummary[];
  /** The inbox has loaded at least once in this session. */
  inboxReady: boolean;
  /** The inbox listener failed and nothing has loaded since. */
  inboxError: boolean;
  /** Listens to the inbox again after an error. */
  retryInbox(): void;
  /** Some conversation of the inbox has a message from the other person you have not read. */
  unread: boolean;
  /** The cached username, or null while it is read (one read per person and session). */
  nameOf(uid: string): string | null;
  /**
   * True when you can chat. Otherwise returns false and, without an account, shows the notice with a Settings action;
   * with an account but no username, asks for one.
   */
  requireAccount(): boolean;
  /** Exact username lookup; null for a malformed name, nobody, or yourself. */
  findUser(name: string): Promise<{ uid: string; username: string } | null>;
  /** Sends a game; `genres` feed the share signal (once per game and session). Resolves false on failure, without a toast. */
  sendGame(chatId: string, game: SharedGame, genres?: string[]): Promise<boolean>;
  /** Whether you blocked the other person; false until known (read once per conversation and session). */
  blocked(chatId: string): boolean;
  /** Rejects when the write fails. */
  setBlocked(chatId: string, on: boolean): Promise<void>;
  /** Whether you blocked this person; false until known (everyone you blocked is read once per session, the first time). */
  hides(uid: string): boolean;
}

export interface ConversationApi {
  /** Oldest first: what the server sent, then your own messages it has not brought yet. */
  messages: ChatMessage[];
  ready: boolean;
  error: boolean;
  hasOlder: boolean;
  loadOlder(): void;
  /** Listens to the conversation again after an error; what was loaded stays. */
  reload(): void;
  /**
   * `onAccepted` runs synchronously when the message is shown as sending (every check passed). Resolves 'skipped' when
   * nothing was attempted, 'failed' when the message stays as failed (it can be retried) and 'sent' once the server has it.
   */
  send(text: string, onAccepted?: () => void): Promise<'sent' | 'failed' | 'skipped'>;
  /** Sends a failed message again with the same id. */
  retry(id: string): void;
}

/** What belongs to one signed-in session across conversations. */
interface Scope {
  key: string;
  names: Map<string, string | null>;
  askedNames: Set<string>;
  /** Last message number used per chat; dropped after any rejected send, so the next one reads the chat again. */
  seq: Map<string, number>;
  seqReads: Map<string, Promise<number>>;
  lastSent: Map<string, number>;
  lastRead: Map<string, number>;
  /** Chats with a message being written (one at a time per chat). */
  busy: Set<string>;
  recorded: Set<number>;
  blocks: Map<string, boolean>;
  askedBlocks: Set<string>;
  blockBusy: Set<string>;
  askedAllBlocks: boolean;
}

interface Internal {
  remote(): ChatRemote;
  now(): number;
  scope(): Scope;
  /** The registered uid that can chat, else null. */
  uid: string | null;
  sessionKey: string;
  active: boolean;
  /** The next number if it is already known (reserving it), else null. */
  takeN(scope: Scope, chatId: string): number | null;
  reserveN(scope: Scope, chatId: string, uid: string): Promise<number>;
  /**
   * Waits out the gap since the last attempt in the chat, then writes. A rejection drops the chat's number, so the next
   * message reads it again (it may be stale: another device, or an answer lost after the write).
   */
  write(scope: Scope, chatId: string, uid: string, n: number, msg: OutgoingMessage): Promise<'sent' | 'duplicate'>;
}

export const ChatContext = createContext<ChatApi | null>(null);
const InternalContext = createContext<Internal | null>(null);

const sessionKeyOf = (s: { uid: string; anonymous: boolean; verified: boolean } | null) =>
  (s ? `${s.anonymous ? 'a' : s.verified ? 'r' : 'u'}:${s.uid}` : '');
const newScope = (key: string): Scope => ({
  key, names: new Map(), askedNames: new Set(), seq: new Map(), seqReads: new Map(), lastSent: new Map(),
  lastRead: new Map(), busy: new Set(), recorded: new Set(), blocks: new Map(), askedBlocks: new Set(), blockBusy: new Set(), askedAllBlocks: false,
});
const isMember = (chatId: string, uid: string) => chatId.split('_').includes(uid);
// currentState can be 'unknown' (or unset) right at startup. Only 'background' pauses: 'inactive' is the app switcher or
// Control Center on iOS, with the app still on screen.
const inForeground = (s: AppStateStatus | string | null | undefined) => s !== 'background';
const isDenied = (e: unknown) => (e as { code?: unknown } | null)?.code === 'permission-denied';
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

interface Props {
  children: ReactNode;
  /** Defaults to Firestore, created the first time it is needed. */
  remote?: ChatRemote;
  now?: () => number;
}

export function ChatProvider({ children, remote, now = Date.now }: Props) {
  const session = useReadySession();
  const identity = useIdentity();
  const { record } = useProfile();
  const { show } = useToast();
  const router = useRouter();
  const copy = useCopy();
  const registered = session && isFullAccount(session) ? session.uid : null;
  const canChat = registered !== null && identity.username !== null;
  const uid = canChat ? registered : null;
  const sessionKey = sessionKeyOf(session);
  const [active, setActive] = useState(() => inForeground(AppState.currentState));
  const [inbox, setInbox] = useState<{ key: string; list: ChatSummary[]; ready: boolean; error: boolean }>(
    { key: '', list: [], ready: false, error: false },
  );
  const [inboxAttempt, setInboxAttempt] = useState(0);
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);

  const remoteRef = useRef<ChatRemote | null>(remote ?? null);
  const nowRef = useRef(now);
  nowRef.current = now;
  const keyRef = useRef(sessionKey);
  keyRef.current = sessionKey;
  const scopeRef = useRef<Scope>(newScope(sessionKey));
  const live = useRef({ record, show, router, copy, identity, session });
  live.current = { record, show, router, copy, identity, session };

  const getRemote = useCallback(() => (remoteRef.current ??= firestoreChatRemote()), []);
  const getScope = useCallback(() => {
    if (scopeRef.current.key !== keyRef.current) scopeRef.current = newScope(keyRef.current);
    return scopeRef.current;
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(inForeground(s)));
    return () => sub.remove();
  }, []);

  // The inbox is live only with an account and while the app is in the foreground.
  useEffect(() => {
    if (uid === null) { setInbox({ key: '', list: [], ready: false, error: false }); return undefined; }
    if (!active) return undefined;
    let on = true;
    const key = sessionKey;
    const stop = getRemote().watchInbox(
      uid,
      (list) => { if (on) setInbox({ key, list, ready: true, error: false }); },
      (err) => {
        if (__DEV__) console.warn(err);
        if (on) setInbox((s) => (s.key === key ? { ...s, error: true } : { key, list: [], ready: false, error: true }));
      },
    );
    return () => { on = false; stop(); };
  }, [uid, sessionKey, active, inboxAttempt, getRemote]);

  const retryInbox = useCallback(() => {
    setInbox((s) => ({ ...s, error: false }));
    setInboxAttempt((n) => n + 1);
  }, []);

  const internal = useMemo<Internal>(() => {
    const takeN = (scope: Scope, chatId: string) => {
      const last = scope.seq.get(chatId);
      if (last === undefined) return null;
      scope.seq.set(chatId, last + 1);
      return last + 1;
    };
    return {
      remote: getRemote,
      now: () => nowRef.current(),
      scope: getScope,
      uid,
      sessionKey,
      active,
      takeN,
      async reserveN(scope, chatId, me) {
        const known = takeN(scope, chatId);
        if (known !== null) return known;
        let read = scope.seqReads.get(chatId);
        if (!read) {
          read = getRemote().chatSeq(chatId, me);
          scope.seqReads.set(chatId, read);
          const clear = () => { scope.seqReads.delete(chatId); };
          read.then(clear, clear);
        }
        const base = await read;
        if (!scope.seq.has(chatId)) scope.seq.set(chatId, base);
        return takeN(scope, chatId) as number;
      },
      async write(scope, chatId, me, n, msg) {
        const last = scope.lastSent.get(chatId);
        if (last !== undefined) {
          const left = last + MESSAGE_GAP_MS - nowRef.current();
          if (left > 0) await wait(left);
        }
        try {
          const result = await getRemote().send(chatId, me, n, msg);
          scope.lastSent.set(chatId, nowRef.current());
          return result;
        } catch (e) {
          scope.seq.delete(chatId);
          // The server may have the message even when the answer was lost, so the gap counts from that attempt too;
          // a refusal wrote nothing.
          if (!isDenied(e)) scope.lastSent.set(chatId, nowRef.current());
          throw e;
        }
      },
    };
  }, [getRemote, getScope, uid, sessionKey, active]);

  const requireAccount = useCallback(() => {
    if (canChat) return true;
    const { show: toast, copy: c, router: r, identity: id } = live.current;
    if (registered !== null) id.requireUsername().catch(() => {});
    else toast(accountGate(live.current.session) === 'verify' ? c.chatNeedsVerify : c.chatNeedsAccount, { label: c.settings, onPress: () => r.push('/settings') });
    return false;
  }, [canChat, registered]);

  const findUser = useCallback(async (raw: string) => {
    const name = normalizeUsername(raw.trim().replace(/^@/, ''));
    if (uid === null || usernameProblem(name) !== null) return null;
    const found = await getRemote().findUser(name);
    return found && found.uid !== uid ? found : null;
  }, [uid, getRemote]);

  const sendGame = useCallback(async (chatId: string, game: SharedGame, genres: string[] = []) => {
    if (uid === null || !isMember(chatId, uid)) return false;
    const scope = getScope();
    if (scope.busy.has(chatId)) return false;
    scope.busy.add(chatId);
    try {
      const n = await internal.reserveN(scope, chatId, uid);
      await internal.write(scope, chatId, uid, n, { kind: 'game', game });
      if (getScope() === scope && genres.length > 0 && !scope.recorded.has(game.appid)) {
        scope.recorded.add(game.appid);
        live.current.record('share', genres);
      }
      return true;
    } catch {
      return false;
    } finally {
      scope.busy.delete(chatId);
    }
  }, [uid, getScope, internal]);

  const setBlocked = useCallback(async (chatId: string, on: boolean) => {
    if (uid === null || !isMember(chatId, uid)) return;
    const scope = getScope();
    if (scope.blockBusy.has(chatId)) return;
    scope.blockBusy.add(chatId);
    const other = otherMember(chatId, uid);
    try {
      // A block that already exists cannot be written again, so the current state is read first.
      let current = scope.blocks.get(chatId);
      if (current === undefined) current = await getRemote().isBlocked(uid, other);
      if (getScope() !== scope) return;
      scope.blocks.set(chatId, current);
      if (current !== on) {
        if (on) await getRemote().block(uid, other); else await getRemote().unblock(uid, other);
        if (getScope() === scope) scope.blocks.set(chatId, on);
      }
    } finally {
      scope.blockBusy.delete(chatId);
      bump();
    }
  }, [uid, getScope, getRemote, bump]);

  const mine = uid !== null && inbox.key === sessionKey;
  const list = mine ? inbox.list : [];
  const inboxReady = mine && inbox.ready;
  const inboxError = mine && inbox.error;
  const api = useMemo<ChatApi>(() => ({
    canChat,
    inbox: list,
    inboxReady,
    inboxError,
    retryInbox,
    unread: uid !== null && list.some((c) => isUnread(c, uid)),
    nameOf: (who) => {
      const scope = getScope();
      if (scope.names.has(who)) return scope.names.get(who) ?? null;
      if (uid !== null && !scope.askedNames.has(who)) {
        scope.askedNames.add(who);
        getRemote().profileName(who).then(
          (name) => { if (getScope() === scope) { scope.names.set(who, name); bump(); } },
          // Asked again the next time it is needed.
          () => { scope.askedNames.delete(who); },
        );
      }
      return null;
    },
    requireAccount,
    findUser,
    sendGame,
    blocked: (chatId) => {
      const scope = getScope();
      const known = scope.blocks.get(chatId);
      if (known !== undefined) return known;
      if (uid !== null && isMember(chatId, uid) && !scope.askedBlocks.has(chatId)) {
        scope.askedBlocks.add(chatId);
        getRemote().isBlocked(uid, otherMember(chatId, uid)).then(
          (on) => { if (getScope() === scope && !scope.blocks.has(chatId)) { scope.blocks.set(chatId, on); bump(); } },
          () => { scope.askedBlocks.delete(chatId); },
        );
      }
      return false;
    },
    setBlocked,
    hides: (who) => {
      if (uid === null) return false;
      const scope = getScope();
      if (!scope.askedAllBlocks) {
        scope.askedAllBlocks = true;
        getRemote().blockedUsers(uid).then(
          (all) => {
            if (getScope() !== scope) return;
            // What was blocked or unblocked meanwhile is newer than this answer.
            for (const other of all) if (!scope.blocks.has(chatIdFor(uid, other))) scope.blocks.set(chatIdFor(uid, other), true);
            bump();
          },
          () => { scope.askedAllBlocks = false; },
        );
      }
      return scope.blocks.get(chatIdFor(uid, who)) === true;
    },
    // A new version gives a new value, so consumers read the names and blocks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [canChat, list, inboxReady, inboxError, retryInbox, uid, requireAccount, findUser, sendGame, setBlocked, getScope, getRemote, bump, version]);

  return (
    <InternalContext.Provider value={internal}>
      <ChatContext.Provider value={api}>{children}</ChatContext.Provider>
    </InternalContext.Provider>
  );
}

export function useChat(): ChatApi {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside <ChatProvider>');
  return ctx;
}

interface ConversationState {
  /** The conversation these data belong to; any other renders as empty. */
  chatId: string | null;
  sessionKey: string;
  /** The listener's latest window plus older pages loaded while open, oldest first. */
  server: ChatMessage[];
  /** Your own messages: sending, failed, or sent and not brought by the listener yet. */
  local: ChatMessage[];
  ready: boolean;
  error: boolean;
  hasOlder: boolean;
}

/** One open conversation; a new one on any chat or session change orphans late results. */
interface Epoch {
  chatId: string | null;
  uid: string | null;
  /** Ids the listener has brought. */
  seen: Set<string>;
  delivered: boolean;
  olderLoaded: boolean;
  loadingOlder: boolean;
  readTimer: ReturnType<typeof setTimeout> | null;
  /** Sends the delayed read mark now, if the session is still the one that asked for it. */
  readNow: (() => void) | null;
  /** A delayed read mark the background cut short; the first delivery after coming back sends it. */
  readOwed: boolean;
  pending: number;
}

const emptyConversation = (chatId: string | null, sessionKey: string): ConversationState => ({
  chatId, sessionKey, server: [], local: [], ready: false, error: false, hasOlder: false,
});
const PENDING = 'pending:';

/** Adds or replaces by id, oldest first. */
function mergeMessages(list: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.createdAt - b.createdAt);
}

/**
 * The listener's window replaces the newest part of what is held, so a message it takes back (a write the server refused)
 * goes away; pages loaded from before the window stay.
 */
function withWindow(held: ChatMessage[], list: ChatMessage[]): ChatMessage[] {
  if (list.length === 0) return [];
  const oldest = Math.min(...list.map((m) => m.createdAt));
  const got = new Set(list.map((m) => m.id));
  return mergeMessages(held.filter((m) => !got.has(m.id) && m.createdAt < oldest), list);
}

const sameContent = (a: ChatMessage, b: ChatMessage) =>
  a.from === b.from && a.kind === b.kind && a.text === b.text && (a.game?.appid ?? null) === (b.game?.appid ?? null);

/**
 * Failed messages whose id the server holds: the same message means it was written after all (sent); another one means
 * that number now belongs to it, so the failed one gives the id up until it is retried.
 */
function settleFailed(s: ConversationState, epoch: Epoch): ConversationState {
  const byId = new Map(s.server.map((m) => [m.id, m]));
  const local = s.local.flatMap((m) => {
    const there = m.status === 'failed' ? byId.get(m.id) : undefined;
    if (!there) return [m];
    if (sameContent(there, m)) return [];
    epoch.pending += 1;
    return [{ ...m, id: `${PENDING}${epoch.pending}` }];
  });
  return { ...s, local };
}

/** Gives `id` to the local message `from`; another local message holding it (a failed one) gives it up. */
function renameLocal(s: ConversationState, epoch: Epoch, from: string, id: string): ConversationState {
  return {
    ...s,
    local: s.local.map((m) => {
      if (m.id === from) return { ...m, id };
      if (m.id === id) { epoch.pending += 1; return { ...m, id: `${PENDING}${epoch.pending}` }; }
      return m;
    }),
  };
}


export function useConversation(chatId: string | null): ConversationApi {
  const internal = useContext(InternalContext);
  const chat = useContext(ChatContext);
  if (!internal || !chat) throw new Error('useConversation must be used inside <ChatProvider>');
  const { show } = useToast();
  const copy = useCopy();
  const { uid, sessionKey, active } = internal;
  const id = chatId !== null && uid !== null && isMember(chatId, uid) ? chatId : null;
  const [state, setState] = useState<ConversationState>(() => emptyConversation(id, sessionKey));
  const [attempt, setAttempt] = useState(0);
  const stateRef = useRef(state);
  const epochRef = useRef<Epoch | null>(null);
  const live = useRef({ internal, chat, show, copy });
  live.current = { internal, chat, show, copy };

  const commit = useCallback((epoch: Epoch, fn: (s: ConversationState) => ConversationState) => {
    if (epochRef.current !== epoch) return;
    stateRef.current = fn(stateRef.current);
    setState(stateRef.current);
  }, []);

  useEffect(() => {
    const epoch: Epoch = {
      chatId: id, uid, seen: new Set(), delivered: false, olderLoaded: false, loadingOlder: false, readTimer: null, readNow: null, readOwed: false, pending: 0,
    };
    epochRef.current = epoch;
    stateRef.current = emptyConversation(id, sessionKey);
    setState(stateRef.current);
    return () => { if (epochRef.current === epoch) epochRef.current = null; };
  }, [id, uid, sessionKey]);

  /** At most one read mark every READ_THROTTLE_MS per chat, the last one delayed; only in the foreground. */
  const requestRead = useCallback((epoch: Epoch) => {
    const inn = live.current.internal;
    if (!inn.active || epoch.chatId === null || epoch.uid === null || epoch.readTimer !== null) return;
    const c = epoch.chatId;
    const me = epoch.uid;
    const scope = inn.scope();
    const mark = () => {
      scope.lastRead.set(c, live.current.internal.now());
      live.current.internal.remote().markRead(c, me).catch(() => {});
    };
    const last = scope.lastRead.get(c);
    const at = inn.now();
    if (last === undefined || at - last >= READ_THROTTLE_MS) { mark(); return; }
    epoch.readNow = () => { if (live.current.internal.scope() === scope) mark(); };
    epoch.readTimer = setTimeout(() => {
      epoch.readTimer = null;
      epoch.readNow = null;
      if (epochRef.current === epoch && live.current.internal.active && live.current.internal.scope() === scope) mark();
    }, last + READ_THROTTLE_MS - at);
  }, []);

  // The open conversation is live only while the app is in the foreground.
  useEffect(() => {
    const epoch = epochRef.current;
    if (!epoch || epoch.chatId === null || epoch.uid === null || !active) return undefined;
    const c = epoch.chatId;
    const me = epoch.uid;
    const stop = live.current.internal.remote().watchMessages(
      c,
      me,
      (list) => {
        if (epochRef.current !== epoch) return;
        const first = !epoch.delivered;
        const fromOther = list.some((m) => m.from !== me && !epoch.seen.has(m.id));
        const owed = epoch.readOwed;
        epoch.delivered = true;
        epoch.readOwed = false;
        for (const m of list) epoch.seen.add(m.id);
        commit(epoch, (s) => {
          const got = new Set(list.map((m) => m.id));
          return settleFailed({
            ...s,
            ready: true,
            error: false,
            server: withWindow(s.server, list),
            local: s.local.filter((m) => m.status !== undefined || !got.has(m.id)),
            hasOlder: first && !epoch.olderLoaded ? list.length >= CHAT_PAGE : s.hasOlder,
          }, epoch);
        });
        // Opening the conversation (once it has messages) and each new message from the other person mark it read. On
        // opening, a chat the inbox already shows as read needs no mark, unless a message is newer than the inbox knows.
        const known = first ? live.current.chat.inbox.find((x) => x.id === c) : undefined;
        const alreadyRead = known !== undefined && !isUnread(known, me) && !list.some((m) => m.from !== me && m.createdAt > known.lastAt);
        if (list.length > 0 && (first ? !alreadyRead : fromOther || owed)) requestRead(epoch);
      },
      (err) => {
        if (__DEV__) console.warn(err);
        commit(epoch, (s) => ({ ...s, error: true }));
      },
    );
    return () => {
      stop();
      if (epoch.readTimer !== null) {
        clearTimeout(epoch.readTimer);
        epoch.readTimer = null;
        const readNow = epoch.readNow;
        epoch.readNow = null;
        // The background owes it to the next delivery; leaving the conversation or changing chat sends it now.
        if (!live.current.internal.active) epoch.readOwed = true;
        else readNow?.();
      }
    };
  }, [id, uid, sessionKey, active, attempt, commit, requestRead]);

  const reload = useCallback(() => {
    const epoch = epochRef.current;
    if (epoch) commit(epoch, (s) => ({ ...s, error: false }));
    setAttempt((n) => n + 1);
  }, [commit]);

  const loadOlder = useCallback(() => {
    const epoch = epochRef.current;
    const s = stateRef.current;
    const oldest = s.server[0];
    if (!epoch || epoch.chatId === null || !s.hasOlder || epoch.loadingOlder || !oldest) return;
    epoch.loadingOlder = true;
    live.current.internal.remote().olderMessages(epoch.chatId, oldest.createdAt).then(
      (page) => {
        if (epochRef.current !== epoch) return;
        epoch.loadingOlder = false;
        epoch.olderLoaded = true;
        commit(epoch, (cur) => settleFailed({ ...cur, server: mergeMessages(page, cur.server), hasOlder: page.length >= CHAT_PAGE }, epoch));
      },
      () => { epoch.loadingOlder = false; },
    );
  }, [commit]);

  /**
   * Writes one of your messages (already shown as sending). `known` is its number when already reserved; null takes the
   * next one. A retry reads the chat's number first: the server may already have this message (an answer lost after the
   * write), otherwise it goes out with the next number.
   */
  const deliver = useCallback(async (epoch: Epoch, scope: Scope, msg: ChatMessage, plan: { n: number | null; retry: boolean }): Promise<'sent' | 'failed'> => {
    const inn = live.current.internal;
    const c = epoch.chatId as string;
    const me = epoch.uid as string;
    const out: OutgoingMessage = msg.kind === 'game' && msg.game ? { kind: 'game', game: msg.game } : { kind: 'text', text: msg.text };
    const prefix = `${me}_`;
    let mid = msg.id;
    const sent = () => {
      const brought = stateRef.current.server.some((m) => m.id === mid);
      commit(epoch, (s) => ({ ...s, local: s.local.flatMap((m) => (m.id !== mid ? [m] : brought ? [] : [{ ...m, status: undefined }])) }));
    };
    try {
      let n = plan.n;
      if (plan.retry) {
        const server = await inn.remote().chatSeq(c, me);
        const tried = mid.startsWith(prefix) ? Number(mid.slice(prefix.length)) : NaN;
        if (Number.isInteger(tried) && tried > 0 && tried <= server) {
          try {
            await inn.write(scope, c, me, tried, out);
            scope.seq.set(c, Math.max(server, tried));
            sent();
            return 'sent';
          } catch (e) {
            // Refused: that number holds another message. Anything else is a plain failure.
            if (!isDenied(e)) throw e;
          }
        }
        n = server + 1;
        scope.seq.set(c, n);
      }
      if (n === null) n = await inn.reserveN(scope, c, me);
      const next = `${me}_${n}`;
      if (next !== mid) {
        const from = mid;
        mid = next;
        commit(epoch, (s) => renameLocal(s, epoch, from, next));
      }
      await inn.write(scope, c, me, n, out);
      sent();
      return 'sent';
    } catch {
      commit(epoch, (s) => settleFailed({ ...s, local: s.local.map((m) => (m.id === mid ? { ...m, status: 'failed' } : m)) }, epoch));
      if (epochRef.current === epoch) live.current.show(live.current.copy.chatFailed);
      return 'failed';
    } finally {
      scope.busy.delete(c);
    }
  }, [commit]);

  const send = useCallback(async (text: string, onAccepted?: () => void) => {
    const { chat: api, internal: inn } = live.current;
    if (!api.requireAccount()) return 'skipped';
    const epoch = epochRef.current;
    if (!epoch || epoch.chatId === null || epoch.uid === null || !validMessageText(text)) return 'skipped';
    const scope = inn.scope();
    if (scope.busy.has(epoch.chatId)) return 'skipped';
    scope.busy.add(epoch.chatId);
    const n = inn.takeN(scope, epoch.chatId);
    epoch.pending += 1;
    const temp = `${PENDING}${epoch.pending}`;
    const msg: ChatMessage = { id: temp, from: epoch.uid, kind: 'text', text: text.trim(), game: null, createdAt: inn.now(), status: 'sending' };
    const mid = n !== null ? `${epoch.uid}_${n}` : temp;
    commit(epoch, (s) => renameLocal({ ...s, local: [...s.local, msg] }, epoch, temp, mid));
    onAccepted?.();
    return deliver(epoch, scope, { ...msg, id: mid }, { n, retry: false });
  }, [commit, deliver]);

  const retry = useCallback((mid: string) => {
    const epoch = epochRef.current;
    const msg = stateRef.current.local.find((m) => m.id === mid && m.status === 'failed');
    if (!epoch || epoch.chatId === null || epoch.uid === null || !msg) return;
    const scope = live.current.internal.scope();
    if (scope.busy.has(epoch.chatId)) return;
    scope.busy.add(epoch.chatId);
    commit(epoch, (s) => ({ ...s, local: s.local.map((m) => (m.id === mid ? { ...m, status: 'sending' } : m)) }));
    void deliver(epoch, scope, { ...msg, status: 'sending' }, { n: null, retry: true });
  }, [commit, deliver]);

  // Data of another chat or session (before the effect above replaces them) render as an empty conversation.
  const view = state.chatId === id && state.sessionKey === sessionKey ? state : emptyConversation(id, sessionKey);

  return useMemo<ConversationApi>(() => {
    const mine = new Map(view.local.map((m) => [m.id, m]));
    const fromServer = new Set(view.server.map((m) => m.id));
    // Your copy wins while it is sending; the server's otherwise.
    const messages = [
      ...view.server.map((m) => { const l = mine.get(m.id); return l?.status ? l : m; }),
      ...view.local.filter((m) => !fromServer.has(m.id)),
    ];
    return { messages, ready: view.ready, error: view.error, hasOlder: view.hasOlder, loadOlder, reload, send, retry };
  }, [view, loadOlder, reload, send, retry]);
}
