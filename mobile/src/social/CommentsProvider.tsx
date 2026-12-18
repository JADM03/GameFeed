import { useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { accountGate, isFullAccount } from '../auth/account';
import { useReadySession } from '../auth/AuthProvider';
import { useToast } from '../components/Toast';
import { useProfile } from '../feed/ProfileProvider';
import { useCopy } from '../settings/SettingsProvider';
import { COMMENT_GAP_MS, commentLikeKey, validCommentText, visibleComments, type CommentItem } from './comments';
import { firestoreCommentsRemote, type CommentsRemote } from './commentsRemote';
import { useIdentity } from './IdentityProvider';

export interface CommentTarget { appid: number; name: string; genres?: string[]; comments?: number; offCatalog?: true }

export interface CommentsApi {
  open(game: CommentTarget): void;
  close(): void;
  target: CommentTarget | null;
  /** Live count once the sheet read it this session, else the catalog's; null for a store game not yet opened. */
  countFor(game: CommentTarget): number | null;
}

export interface ThreadApi {
  status: 'loading' | 'ready' | 'error';
  count: number;
  /** Comments to show: your own new ones first, deleted ones without visible replies left out. */
  items: CommentItem[];
  /** Visible replies of a comment, in order. */
  repliesOf(cid: string): CommentItem[];
  repliesShown(cid: string): boolean;
  hasMore: boolean;
  hasMoreReplies(cid: string): boolean;
  loadMore(): void;
  retry(): void;
  toggleReplies(cid: string): void;
  loadMoreReplies(cid: string): void;
  canWrite: boolean;
  posting: boolean;
  /**
   * `onAccepted` runs synchronously when the optimistic item is inserted (every check passed). Resolves 'skipped' when nothing
   * was attempted, 'failed' when the post was rolled back and 'posted' when the server accepted it.
   */
  post(text: string, parent: string | null, onAccepted?: () => void): Promise<'posted' | 'failed' | 'skipped'>;
  remove(id: string, parent: string | null): void;
  isLiked(id: string, parent: string | null): boolean;
  toggleLike(id: string, parent: string | null): void;
}

/** A live count and the thread that read it; only that thread may move it. */
interface Live { owner: object; n: number }

/** What belongs to one signed-in session across threads. */
interface Scope { key: string; lastPost: Map<number, number>; recorded: Set<number> }

interface Internal {
  remote(): CommentsRemote;
  now(): number;
  scope(): Scope;
  live(appid: number): Live | undefined;
  setLive(appid: number, owner: object, n: number): void;
  bumpLive(appid: number, owner: object, delta: number): void;
  /** Closes the sheet, e.g. before navigating away from it. */
  close(): void;
}

export const CommentsContext = createContext<CommentsApi | null>(null);
const InternalContext = createContext<Internal | null>(null);

const sessionKeyOf = (s: { uid: string; anonymous: boolean; verified: boolean } | null) =>
  (s ? `${s.anonymous ? 'a' : s.verified ? 'r' : 'u'}:${s.uid}` : '');

interface Props {
  children: ReactNode;
  /** Defaults to Firestore, created the first time a thread needs it. */
  remote?: CommentsRemote;
  now?: () => number;
}

export function CommentsProvider({ children, remote, now = Date.now }: Props) {
  const session = useReadySession();
  const [target, setTarget] = useState<CommentTarget | null>(null);
  const [version, setVersion] = useState(0);
  const liveRef = useRef(new Map<number, Live>());
  const remoteRef = useRef<CommentsRemote | null>(remote ?? null);
  const key = sessionKeyOf(session);
  const keyRef = useRef(key);
  keyRef.current = key;
  const scopeRef = useRef<Scope>({ key, lastPost: new Map(), recorded: new Set() });
  const nowRef = useRef(now);
  nowRef.current = now;

  const internal = useMemo<Internal>(() => ({
    remote: () => (remoteRef.current ??= firestoreCommentsRemote()),
    now: () => nowRef.current(),
    scope: () => {
      if (scopeRef.current.key !== keyRef.current) scopeRef.current = { key: keyRef.current, lastPost: new Map(), recorded: new Set() };
      return scopeRef.current;
    },
    live: (appid) => liveRef.current.get(appid),
    setLive: (appid, owner, n) => {
      liveRef.current.set(appid, { owner, n });
      setVersion((v) => v + 1);
    },
    bumpLive: (appid, owner, delta) => {
      const entry = liveRef.current.get(appid);
      if (entry?.owner !== owner) return;
      liveRef.current.set(appid, { owner, n: Math.max(0, entry.n + delta) });
      setVersion((v) => v + 1);
    },
    close: () => setTarget(null),
    // A new version gives the threads a new value, so they read the live counts again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [version]);

  const open = useCallback((game: CommentTarget) => setTarget(game), []);
  const close = useCallback(() => setTarget(null), []);
  const api = useMemo<CommentsApi>(() => ({
    open,
    close,
    target,
    countFor: (game) => {
      const entry = internal.live(game.appid);
      if (entry) return entry.n;
      return game.offCatalog ? null : game.comments ?? 0;
    },
  }), [open, close, target, internal]);

  return (
    <InternalContext.Provider value={internal}>
      <CommentsContext.Provider value={api}>{children}</CommentsContext.Provider>
    </InternalContext.Provider>
  );
}

export function useComments(): CommentsApi {
  const ctx = useContext(CommentsContext);
  if (!ctx) throw new Error('useComments must be used inside <CommentsProvider>');
  return ctx;
}

interface Replies {
  /** Replies read from the server, in order. */
  items: CommentItem[];
  /** Replies posted in this thread that no page has brought yet. */
  mine: CommentItem[];
  cursor: unknown | null;
  loaded: boolean;
  shown: boolean;
}

interface ThreadState {
  /** The thread these data belong to; any other renders as empty. */
  appid: number | null;
  sessionKey: string;
  status: ThreadApi['status'];
  top: CommentItem[];
  mine: CommentItem[];
  cursor: unknown | null;
  replies: Record<string, Replies>;
  /** Keys whose like state is known (only those can be toggled). */
  known: Set<string>;
  /** Keys the account had liked when they were read (the read counts include those likes). */
  base: Set<string>;
  /** Keys shown as liked. */
  liked: Set<string>;
  posting: boolean;
}

/** Everything one thread does; a new one on any target or session change orphans late results. */
interface Epoch {
  appid: number | null;
  uid: string | null;
  posting: boolean;
  seq: number;
  /** In-flight reads: 'top' or a comment id. */
  loading: Set<string>;
  /** Likes the server is known to have. */
  server: Set<string>;
  want: Map<string, boolean>;
  busy: Set<string>;
}

const emptyThread = (appid: number | null, sessionKey: string): ThreadState => ({
  appid, sessionKey, status: 'loading', top: [], mine: [], cursor: null, replies: {},
  known: new Set(), base: new Set(), liked: new Set(), posting: false,
});
const noReplies: Replies = { items: [], mine: [], cursor: null, loaded: false, shown: false };
const PENDING = 'pending:';

/** `mine` first, then the read ones not already in it. */
function merged(first: CommentItem[], rest: CommentItem[]): CommentItem[] {
  const seen = new Set(first.map((c) => c.id));
  return [...first, ...rest.filter((c) => !seen.has(c.id))];
}

function withNew(list: CommentItem[], page: CommentItem[]): CommentItem[] {
  const seen = new Set(list.map((c) => c.id));
  return [...list, ...page.filter((c) => !seen.has(c.id))];
}

/** Applies fn to one comment (parent null) or reply, in the read ones and in your own. */
function updateItem(s: ThreadState, id: string, parent: string | null, fn: (c: CommentItem) => CommentItem): ThreadState {
  const map = (list: CommentItem[]) => list.map((c) => (c.id === id ? fn(c) : c));
  if (parent === null) return { ...s, top: map(s.top), mine: map(s.mine) };
  const r = s.replies[parent] ?? noReplies;
  return { ...s, replies: { ...s.replies, [parent]: { ...r, items: map(r.items), mine: map(r.mine) } } };
}

const addReplies = (s: ThreadState, parent: string | null, delta: number) =>
  parent === null ? s : updateItem(s, parent, null, (c) => ({ ...c, replies: Math.max(0, c.replies + delta) }));

function findItem(s: ThreadState, id: string, parent: string | null): CommentItem | undefined {
  const r = parent === null ? null : s.replies[parent] ?? noReplies;
  const lists = r ? [r.items, r.mine] : [s.top, s.mine];
  for (const list of lists) {
    const found = list.find((c) => c.id === id);
    if (found) return found;
  }
  return undefined;
}

function addAll(set: Set<string>, keys: Iterable<string>): Set<string> {
  const next = new Set(set);
  for (const k of keys) next.add(k);
  return next;
}

function withKey(set: Set<string>, key: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(key); else next.delete(key);
  return next;
}

export function useCommentThread(target: CommentTarget | null, remote?: CommentsRemote): ThreadApi {
  const internal = useContext(InternalContext);
  if (!internal) throw new Error('useCommentThread must be used inside <CommentsProvider>');
  const session = useReadySession();
  const identity = useIdentity();
  const { record } = useProfile();
  const { show } = useToast();
  const router = useRouter();
  const copy = useCopy();
  const uid = session && isFullAccount(session) ? session.uid : null;
  const sessionKey = sessionKeyOf(session);
  const appid = target?.appid ?? null;
  const [reload, setReload] = useState(0);
  const [state, setState] = useState<ThreadState>(() => emptyThread(appid, sessionKey));
  const stateRef = useRef(state);
  const epochRef = useRef<Epoch | null>(null);
  // The latest of everything the async code below reads.
  const live = useRef({ session, identity, record, show, router, copy, target, internal, remote });
  live.current = { session, identity, record, show, router, copy, target, internal, remote };
  const getRemote = () => live.current.remote ?? live.current.internal.remote();

  const commit = useCallback((epoch: Epoch, fn: (s: ThreadState) => ThreadState) => {
    if (epochRef.current !== epoch) return;
    stateRef.current = fn(stateRef.current);
    setState(stateRef.current);
  }, []);

  /** Asks which of the items the account liked; nothing for anonymous readers or your own unsaved posts. */
  const readLikes = useCallback((epoch: Epoch, items: CommentItem[]) => {
    const list = items.filter((c) => !c.id.startsWith(PENDING)).map(({ id, parent }) => ({ id, parent }));
    if (epoch.uid === null || epoch.appid === null || list.length === 0) return;
    const a = epoch.appid;
    const keys = list.map((c) => commentLikeKey(a, c.id, c.parent));
    getRemote().likedAmong(epoch.uid, a, list).then(
      (found) => {
        if (epochRef.current !== epoch) return;
        const hits = keys.filter((k) => found.has(k) && !epoch.want.has(k) && !epoch.busy.has(k));
        for (const k of hits) epoch.server.add(k);
        commit(epoch, (s) => ({ ...s, known: addAll(s.known, keys), base: addAll(s.base, hits), liked: addAll(s.liked, hits) }));
      },
      // Unknown likes show as not liked; a like the server already has is then refused and rolled back.
      () => commit(epoch, (s) => ({ ...s, known: addAll(s.known, keys) })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit]);

  // A new target or session starts over: the count and the first page in parallel, then the likes among them.
  useEffect(() => {
    const epoch: Epoch = { appid, uid, posting: false, seq: 0, loading: new Set(), server: new Set(), want: new Map(), busy: new Set() };
    epochRef.current = epoch;
    stateRef.current = emptyThread(appid, sessionKey);
    setState(stateRef.current);
    if (appid !== null) {
      const r = getRemote();
      Promise.all([r.count(appid), r.comments(appid)]).then(
        ([n, page]) => {
          if (epochRef.current !== epoch) return;
          live.current.internal.setLive(appid, epoch, n);
          commit(epoch, (s) => ({ ...s, status: 'ready', top: page.items, cursor: page.cursor }));
          readLikes(epoch, page.items);
        },
        (err) => {
          // In development this shows the error, which for a missing Firestore index carries the link that creates it.
          if (__DEV__) console.warn(err);
          commit(epoch, (s) => ({ ...s, status: 'error' }));
        },
      );
    }
    return () => { if (epochRef.current === epoch) epochRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appid, uid, sessionKey, reload, commit, readLikes]);

  /** Account gate shared by writing and liking; `then` runs with the username once there is one. */
  const gate = useCallback((then: (username: string) => void, denied?: () => void) => {
    const { session: s, identity: id, show: toast, router: r, copy: c, internal: inn } = live.current;
    if (accountGate(s) !== 'ok' || id.status === 'none') {
      // Settings opens below the sheet, so the sheet goes first.
      toast(accountGate(s) === 'verify' ? c.commentNeedsVerify : c.commentNeedsAccount, { label: c.settings, onPress: () => { inn.close(); r.push('/settings'); } });
      denied?.();
      return;
    }
    if (id.username !== null) { then(id.username); return; }
    id.requireUsername().then((name) => { if (name !== null) then(name); else denied?.(); }, () => denied?.());
  }, []);

  const loadMore = useCallback(() => {
    const epoch = epochRef.current;
    const s = stateRef.current;
    if (!epoch || epoch.appid === null || s.status !== 'ready' || s.cursor === null || epoch.loading.has('top')) return;
    epoch.loading.add('top');
    getRemote().comments(epoch.appid, s.cursor).then(
      (page) => {
        if (epochRef.current !== epoch) return;
        epoch.loading.delete('top');
        commit(epoch, (cur) => ({ ...cur, top: withNew(cur.top, page.items), cursor: page.cursor }));
        readLikes(epoch, page.items);
      },
      () => { epoch.loading.delete('top'); },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit, readLikes]);

  const loadReplies = useCallback((epoch: Epoch, cid: string) => {
    const r = stateRef.current.replies[cid] ?? noReplies;
    if (epoch.appid === null || epoch.loading.has(cid) || (r.loaded && r.cursor === null)) return;
    epoch.loading.add(cid);
    getRemote().replies(epoch.appid, cid, r.loaded ? r.cursor : undefined).then(
      (page) => {
        if (epochRef.current !== epoch) return;
        epoch.loading.delete(cid);
        const got = new Set(page.items.map((c) => c.id));
        commit(epoch, (s) => {
          const cur = s.replies[cid] ?? noReplies;
          const next: Replies = {
            ...cur, items: withNew(cur.items, page.items), mine: cur.mine.filter((c) => !got.has(c.id)), cursor: page.cursor, loaded: true,
          };
          return { ...s, replies: { ...s.replies, [cid]: next } };
        });
        readLikes(epoch, page.items);
      },
      () => { epoch.loading.delete(cid); },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit, readLikes]);

  const toggleReplies = useCallback((cid: string) => {
    const epoch = epochRef.current;
    if (!epoch) return;
    const r = stateRef.current.replies[cid] ?? noReplies;
    commit(epoch, (s) => {
      const cur = s.replies[cid] ?? noReplies;
      return { ...s, replies: { ...s.replies, [cid]: { ...cur, shown: !r.shown } } };
    });
    if (!r.shown && !r.loaded) loadReplies(epoch, cid);
  }, [commit, loadReplies]);

  const loadMoreReplies = useCallback((cid: string) => {
    const epoch = epochRef.current;
    if (epoch) loadReplies(epoch, cid);
  }, [loadReplies]);

  const retry = useCallback(() => {
    if (stateRef.current.status === 'error') setReload((n) => n + 1);
  }, []);

  const post = useCallback((text: string, parent: string | null, onAccepted?: () => void) => new Promise<'posted' | 'failed' | 'skipped'>((resolve) => {
    const epoch = epochRef.current;
    if (!epoch || epoch.posting) { resolve('skipped'); return; }
    gate((username) => {
      // The thread or the session may have changed while the username dialog was open.
      const a = epoch.appid;
      if (epochRef.current !== epoch || epoch.posting || a === null || epoch.uid === null) { resolve('skipped'); return; }
      if (stateRef.current.status !== 'ready' || parent?.startsWith(PENDING)) { resolve('skipped'); return; }
      if (!validCommentText(text)) { resolve('skipped'); return; }
      const { internal: inn, show: toast, copy: c } = live.current;
      const scope = inn.scope();
      const at = inn.now();
      const last = scope.lastPost.get(a);
      if (last !== undefined && at - last < COMMENT_GAP_MS) { toast(c.commentTooSoon); resolve('skipped'); return; }
      const genres = live.current.target?.genres ?? [];
      epoch.posting = true;
      epoch.seq += 1;
      const temp: CommentItem = {
        id: `${PENDING}${epoch.seq}`, parent, uid: epoch.uid, username, text: text.trim(), createdAt: at, likes: 0, replies: 0, deleted: false,
      };
      const place = (s: ThreadState, item: CommentItem): ThreadState => {
        if (parent === null) return { ...s, mine: [item, ...s.mine] };
        const r = s.replies[parent] ?? noReplies;
        return { ...s, replies: { ...s.replies, [parent]: { ...r, mine: [...r.mine, item] } } };
      };
      const drop = (s: ThreadState): ThreadState => {
        if (parent === null) return { ...s, mine: s.mine.filter((x) => x.id !== temp.id) };
        const r = s.replies[parent] ?? noReplies;
        return { ...s, replies: { ...s.replies, [parent]: { ...r, mine: r.mine.filter((x) => x.id !== temp.id) } } };
      };
      commit(epoch, (s) => ({ ...addReplies(place(s, temp), parent, 1), posting: true }));
      inn.bumpLive(a, epoch, 1);
      onAccepted?.();
      getRemote().post(epoch.uid, username, a, text, parent).then(
        (saved) => {
          if (inn.scope() === scope) {
            scope.lastPost.set(a, inn.now());
            if (genres.length > 0 && !scope.recorded.has(a)) {
              scope.recorded.add(a);
              live.current.record('comment', genres);
            }
          }
          if (epochRef.current !== epoch) { resolve('posted'); return; }
          epoch.posting = false;
          const key = commentLikeKey(a, saved.id, parent);
          commit(epoch, (s) => ({ ...place(drop(s), saved), posting: false, known: withKey(s.known, key, true) }));
          resolve('posted');
        },
        () => {
          inn.bumpLive(a, epoch, -1);
          if (epochRef.current !== epoch) { resolve('failed'); return; }
          epoch.posting = false;
          commit(epoch, (s) => ({ ...addReplies(drop(s), parent, -1), posting: false }));
          live.current.show(live.current.copy.commentFailed);
          resolve('failed');
        },
      );
    }, () => resolve('skipped'));
  }), [commit, gate]);

  const remove = useCallback((id: string, parent: string | null) => {
    const epoch = epochRef.current;
    const a = epoch?.appid ?? null;
    if (!epoch || a === null || epoch.uid === null || id.startsWith(PENDING)) return;
    const before = findItem(stateRef.current, id, parent);
    if (!before || before.deleted) return;
    const { internal: inn } = live.current;
    commit(epoch, (s) => addReplies(updateItem(s, id, parent, (c) => ({ ...c, deleted: true, text: '' })), parent, -1));
    inn.bumpLive(a, epoch, -1);
    getRemote().remove(epoch.uid, a, id, parent).then(
      () => {},
      () => {
        inn.bumpLive(a, epoch, 1);
        if (epochRef.current !== epoch) return;
        commit(epoch, (s) => addReplies(updateItem(s, id, parent, (c) => ({ ...c, deleted: false, text: before.text })), parent, 1));
        live.current.show(live.current.copy.commentDeleteFailed);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit]);

  /** Sends the desired like state of one comment when it differs from the server's; one write at a time per comment. */
  const flush = useCallback(function flush(epoch: Epoch, key: string, id: string, parent: string | null) {
    const want = epoch.want.get(key);
    if (want === undefined || epoch.busy.has(key) || epoch.uid === null || epoch.appid === null) return;
    if (want === epoch.server.has(key)) { epoch.want.delete(key); return; }
    epoch.busy.add(key);
    const r = getRemote();
    const write = want ? r.like(epoch.uid, epoch.appid, id, parent, live.current.internal.now()) : r.unlike(epoch.uid, epoch.appid, id, parent);
    write.then(
      () => {
        if (epochRef.current !== epoch) return;
        if (want) epoch.server.add(key); else epoch.server.delete(key);
        epoch.busy.delete(key);
        flush(epoch, key, id, parent);
      },
      () => {
        if (epochRef.current !== epoch) return;
        epoch.busy.delete(key);
        epoch.want.delete(key);
        commit(epoch, (s) => ({ ...s, liked: withKey(s.liked, key, epoch.server.has(key)) }));
        live.current.show(live.current.copy.commentLikeFailed);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit]);

  const toggleLike = useCallback((id: string, parent: string | null) => {
    const epoch = epochRef.current;
    if (!epoch) return;
    gate(() => {
      if (epochRef.current !== epoch || epoch.appid === null || id.startsWith(PENDING)) return;
      const key = commentLikeKey(epoch.appid, id, parent);
      const s = stateRef.current;
      if (!s.known.has(key)) return;
      const next = !s.liked.has(key);
      commit(epoch, (cur) => ({ ...cur, liked: withKey(cur.liked, key, next) }));
      epoch.want.set(key, next);
      flush(epoch, key, id, parent);
    });
  }, [commit, gate, flush]);

  // Data of another target or session (before the effect above replaces them) render as an empty thread.
  const view = state.appid === appid && state.sessionKey === sessionKey ? state : emptyThread(appid, sessionKey);
  const entry = appid !== null ? internal.live(appid) : undefined;
  const count = entry && epochRef.current !== null && entry.owner === epochRef.current && view === state ? entry.n : 0;
  const canWrite = uid !== null && identity.status !== 'none';

  return useMemo<ThreadApi>(() => {
    const a = view.appid ?? 0;
    const shown = (c: CommentItem): CommentItem => {
      const key = commentLikeKey(a, c.id, c.parent);
      const delta = (view.liked.has(key) ? 1 : 0) - (view.base.has(key) ? 1 : 0);
      return delta === 0 ? c : { ...c, likes: Math.max(0, c.likes + delta) };
    };
    const rawReplies = (cid: string) => {
      const r = view.replies[cid] ?? noReplies;
      return merged(r.items, r.mine);
    };
    const top = merged(view.mine, view.top);
    return {
      status: view.status,
      count,
      items: visibleComments(top, rawReplies).map(shown),
      repliesOf: (cid) => rawReplies(cid).filter((c) => !c.deleted).map(shown),
      repliesShown: (cid) => view.replies[cid]?.shown ?? false,
      hasMore: view.status === 'ready' && view.cursor !== null,
      hasMoreReplies: (cid) => {
        const r = view.replies[cid] ?? noReplies;
        if (r.loaded) return r.cursor !== null;
        const parent = top.find((c) => c.id === cid);
        return (parent?.replies ?? 0) > r.mine.length;
      },
      loadMore,
      retry,
      toggleReplies,
      loadMoreReplies,
      canWrite,
      posting: view.posting,
      post,
      remove,
      isLiked: (id, parent) => view.liked.has(commentLikeKey(a, id, parent)),
      toggleLike,
    };
  }, [view, count, canWrite, loadMore, retry, toggleReplies, loadMoreReplies, post, remove, toggleLike]);
}
