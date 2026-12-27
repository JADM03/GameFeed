import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { accountGate, isFullAccount, sessionKeyOf } from '../auth/account';
import { useReadySession } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';
import { useProfile } from '../feed/ProfileProvider';
import { isPermissionDenied } from '../firebase/firestore';
import { useCopy } from '../settings/SettingsProvider';
import { chatIdFor, isUnread, MESSAGE_GAP_MS, otherMember, type ChatSummary, type SharedGame } from './chat';
import { ChatContext, InternalContext, isMember, type ChatApi, type ChatInternals, type ChatScope } from './chatContext';
import { firestoreChatRemote, type ChatRemote } from './chatRemote';
import { useIdentity } from './IdentityProvider';
import { normalizeUsername, usernameProblem } from './username';

const newScope = (key: string): ChatScope => ({
  key, names: new Map(), askedNames: new Set(), seq: new Map(), seqReads: new Map(), lastSent: new Map(),
  lastRead: new Map(), busy: new Set(), recorded: new Set(), blocks: new Map(), askedBlocks: new Set(),
  blockBusy: new Set(), askedAllBlocks: false,
});
// currentState can be 'unknown' (or unset) right at startup. Only 'background' pauses: 'inactive' is the app switcher or
// Control Center on iOS, with the app still on screen.
const inForeground = (s: AppStateStatus | string | null | undefined) => s !== 'background';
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
  const scopeRef = useRef<ChatScope>(newScope(sessionKey));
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

  const internal = useMemo<ChatInternals>(() => {
    const takeN = (scope: ChatScope, chatId: string) => {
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
          if (!isPermissionDenied(e)) scope.lastSent.set(chatId, nowRef.current());
          throw e;
        }
      },
    };
  }, [getRemote, getScope, uid, sessionKey, active]);

  const requireAccount = useCallback(() => {
    if (canChat) return true;
    const { show: toast, copy: c, router: r, identity: id } = live.current;
    if (registered !== null) id.requireUsername().catch(() => {});
    else {
      const notice = accountGate(live.current.session) === 'verify' ? c.chatNeedsVerify : c.chatNeedsAccount;
      toast(notice, { label: c.settings, onPress: () => r.push('/settings') });
    }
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

  const nameOf = useCallback((who: string) => {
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
    nameOf,
    gone: (who) => nameOf(who) === null && getScope().names.has(who),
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
  }), [
    canChat, list, inboxReady, inboxError, retryInbox, uid, requireAccount, findUser, sendGame, setBlocked, getScope,
    getRemote, bump, nameOf, version,
  ]);

  return (
    <InternalContext.Provider value={internal}>
      <ChatContext.Provider value={api}>{children}</ChatContext.Provider>
    </InternalContext.Provider>
  );
}
