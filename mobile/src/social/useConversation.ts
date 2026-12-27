import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '../components/Toast';
import { isPermissionDenied } from '../firebase/firestore';
import { useCopy } from '../settings/SettingsProvider';
import { CHAT_PAGE, isUnread, READ_THROTTLE_MS, validMessageText, type ChatMessage } from './chat';
import { ChatContext, InternalContext, isMember, type ChatScope } from './chatContext';
import type { OutgoingMessage } from './chatRemote';

interface ConversationApi {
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

/** The messages of one conversation, live while it is open and the app is in the foreground. */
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
      chatId: id, uid, seen: new Set(), delivered: false, olderLoaded: false, loadingOlder: false,
      readTimer: null, readNow: null, readOwed: false, pending: 0,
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
        commit(epoch, (cur) => settleFailed({
          ...cur, server: mergeMessages(page, cur.server), hasOlder: page.length >= CHAT_PAGE,
        }, epoch));
      },
      () => { epoch.loadingOlder = false; },
    );
  }, [commit]);

  /**
   * Writes one of your messages (already shown as sending). `known` is its number when already reserved; null takes the
   * next one. A retry reads the chat's number first: the server may already have this message (an answer lost after the
   * write), otherwise it goes out with the next number.
   */
  const deliver = useCallback(async (
    epoch: Epoch, scope: ChatScope, msg: ChatMessage, plan: { n: number | null; retry: boolean },
  ): Promise<'sent' | 'failed'> => {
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
            if (!isPermissionDenied(e)) throw e;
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
    const msg: ChatMessage = {
      id: temp, from: epoch.uid, kind: 'text', text: text.trim(), game: null, createdAt: inn.now(), status: 'sending',
    };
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
