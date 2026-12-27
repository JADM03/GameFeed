import type { Catalog, CatalogGame, PriceEntry, RegionPrices } from '@shared/catalog';
import type { KeyValueStore } from '../src/data/catalogClient';

export function memoryStore(initial: Record<string, string> = {}): KeyValueStore {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => { map.set(k, v); },
    removeItem: async (k) => { map.delete(k); },
  };
}

export function fakeFetch(routes: Record<string, unknown>): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0]) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = Object.keys(routes).find((p) => url.endsWith(p));
    if (path === undefined) return { ok: false, status: 404, json: async () => ({}) } as Response;
    return { ok: true, status: 200, json: async () => routes[path] } as Response;
  }) as typeof fetch;
}

export const catalog: Catalog = { version: 1, generatedAt: '2026-12-10T00:00:00Z', games: [] };
export const pricesEs: RegionPrices = { version: 1, region: 'es', currency: 'EUR', generatedAt: '2026-12-10T00:00:00Z', prices: {} };
export const pricesUs: RegionPrices = { version: 1, region: 'us', currency: 'USD', generatedAt: '2026-12-10T00:00:00Z', prices: {} };

export function game(overrides: Partial<CatalogGame> = {}): CatalogGame {
  return {
    appid: 1, name: 'Game', genres: [], categories: [], tags: [], releaseDate: null, releaseDateRaw: '',
    comingSoon: false, reviewCount: 100, isFree: false, groups: [], quality: 'ok', likes: 0, comments: 0,
    trailer: { hls: 'h', mp4: 'm', thumbnail: 't' }, headerImage: '',
    ...overrides,
  };
}

export function prices(map: Record<number, PriceEntry>, currency = 'EUR'): RegionPrices {
  return {
    version: 1, region: 'es', currency, generatedAt: '2026-12-10T00:00:00Z',
    prices: Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v])),
  };
}

/** Captures AppState 'change' listeners so tests can simulate the app going to background and back. */
export function fakeAppState() {
  const { AppState } = require('react-native') as typeof import('react-native');
  const listeners = new Set<(s: string) => void>();
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, fn: (s: string) => void) => {
    listeners.add(fn);
    return { remove: () => { listeners.delete(fn); } };
  }) as unknown as typeof AppState.addEventListener);
  return {
    emit: (state: 'active' | 'background' | 'inactive') => listeners.forEach((fn) => fn(state)),
    listenerCount: () => listeners.size,
    restore: () => spy.mockRestore(),
  };
}

import type { AuthErrorCode, AuthService, AuthUser } from '../src/auth/authService';

export interface FakeAuthService extends AuthService {
  /** Marks the email as verified; the user only sees it after reloadUser. */
  verify(email: string): void;
  verificationsSent: number;
  failAnonymous: AuthErrorCode | null;
  failVerification: AuthErrorCode | null;
  failDelete: AuthErrorCode | null;
  existing: Record<string, string>;
  current(): AuthUser | null;
}

/** In-memory auth: onChange fires synchronously, errors can be injected, uids are unique. */
export function fakeAuthService(opts: { existing?: Record<string, string>; failAnonymous?: AuthErrorCode | null; verified?: string[] } = {}): FakeAuthService {
  const { AuthError } = require('../src/auth/authService') as typeof import('../src/auth/authService');
  let user: AuthUser | null = null;
  let seq = 0;
  const verifiedEmails = new Set(opts.verified ?? []);
  const listeners = new Set<(u: AuthUser | null) => void>();
  const emit = () => listeners.forEach((cb) => cb(user));
  const svc: FakeAuthService = {
    failAnonymous: opts.failAnonymous ?? null,
    existing: { ...(opts.existing ?? {}) },
    failVerification: null,
    failDelete: null,
    verificationsSent: 0,
    verify: (email) => { verifiedEmails.add(email); },
    current: () => user,
    onChange(cb) {
      listeners.add(cb);
      cb(user);
      return () => { listeners.delete(cb); };
    },
    async signInAnonymously() {
      if (svc.failAnonymous) throw new AuthError(svc.failAnonymous);
      seq += 1;
      user = { uid: `anon-${seq}`, email: null, anonymous: true, emailVerified: false };
      emit();
    },
    async linkEmail(email, password) {
      if (!user) throw new AuthError('unknown');
      if (!email.includes('@')) throw new AuthError('invalid-email');
      if (password.length < 6) throw new AuthError('weak-password');
      if (svc.existing[email] !== undefined) throw new AuthError('email-in-use');
      svc.existing[email] = password;
      user = { uid: user.uid, email, anonymous: false, emailVerified: verifiedEmails.has(email) };
      emit();
      svc.verificationsSent += 1;
    },
    async signInEmail(email, password) {
      if (svc.existing[email] !== password) throw new AuthError('wrong-credentials');
      seq += 1;
      user = { uid: `user-${seq}`, email, anonymous: false, emailVerified: verifiedEmails.has(email) };
      emit();
    },
    async signOut() {
      user = null;
      emit();
    },
    async sendPasswordReset(email) {
      if (!email.includes('@')) throw new AuthError('invalid-email');
    },
    async refreshToken() {},
    async sendVerification() {
      if (!user) throw new AuthError('unknown');
      if (svc.failVerification) throw new AuthError(svc.failVerification);
      svc.verificationsSent += 1;
    },
    async reloadUser() {
      if (!user) return;
      user = { ...user, emailVerified: user.email !== null && verifiedEmails.has(user.email) };
      emit();
    },
    async reauthenticate(password) {
      if (!user?.email || svc.existing[user.email] !== password) throw new AuthError('wrong-credentials');
    },
    async deleteUser(password) {
      await svc.reauthenticate(password);
      if (svc.failDelete) throw new AuthError(svc.failDelete);
      delete svc.existing[user!.email!];
      user = null;
      emit();
    },
  };
  return svc;
}

export function authWrapper(svc: AuthService) {
  const { AuthProvider } = require('../src/auth/AuthProvider') as typeof import('../src/auth/AuthProvider');
  const React = require('react') as typeof import('react');
  return function AuthWrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(AuthProvider, { service: svc, children });
  };
}

import type { Settings } from '../src/settings/settings';

export const enSettings: Settings = { version: 1, region: 'us', language: 'en', regionChosen: false, languageChosen: false, rotateToFullscreen: true, hideOffensive: true };

type RenderOptions = NonNullable<Parameters<typeof import('@testing-library/react-native').render>[1]>;

/** A comments API with the sheet closed, for tests that render trailers without the real provider. */
export const fakeComments = { open: () => {}, close: () => {}, target: null, countFor: (g: { comments?: number; offCatalog?: true }) => (g.offCatalog ? null : g.comments ?? 0) };

/** A share sheet that never opens, for tests that render buttons without the real provider. */
export const fakeShare = { open: () => {}, close: () => {}, target: null };

/** A likes API with nobody liking anything, for tests that render trailers without the real provider. */
export const fakeLikes = { isLiked: () => false, count: (g: { likes?: number }) => g.likes ?? 0, toggle: () => {} };

/**
 * render() inside Settings, Profile and Cart providers that start in English and empty, and never touch real storage.
 * `cartStore` lets a test start from a stored cart.
 */
export function renderWithSettings(ui: React.ReactElement, { cartStore, ...options }: RenderOptions & { cartStore?: KeyValueStore } = {}) {
  const { render } = require('@testing-library/react-native') as typeof import('@testing-library/react-native');
  const { SettingsProvider } = require('../src/settings/SettingsProvider') as typeof import('../src/settings/SettingsProvider');
  const React = require('react') as typeof import('react');
  return render(ui, {
    ...options,
    wrapper: function SettingsWrapper({ children }: { children: React.ReactNode }) {
      const { ProfileProvider } = require('../src/feed/ProfileProvider') as typeof import('../src/feed/ProfileProvider');
      const { CartProvider } = require('../src/cart/CartProvider') as typeof import('../src/cart/CartProvider');
      const { SavedProvider } = require('../src/saved/SavedProvider') as typeof import('../src/saved/SavedProvider');
      const { ToastProvider } = require('../src/components/Toast') as typeof import('../src/components/Toast');
      const { SaveActionProvider } = require('../src/components/FolderSheet') as typeof import('../src/components/FolderSheet');
      const { LikesContext } = require('../src/social/LikesProvider') as typeof import('../src/social/LikesProvider');
      const { CommentsContext } = require('../src/social/CommentsProvider') as typeof import('../src/social/CommentsProvider');
      const { ChatContext } = require('../src/social/chatContext') as typeof import('../src/social/chatContext');
      const { ShareSheetContext } = require('../src/social/ShareSheetProvider') as typeof import('../src/social/ShareSheetProvider');
      const { ReportsContext } = require('../src/social/ReportsProvider') as typeof import('../src/social/ReportsProvider');
      const withReports = React.createElement(ReportsContext.Provider, { value: fakeReports, children });
      const withShare = React.createElement(ShareSheetContext.Provider, { value: fakeShare, children: withReports });
      const withChat = React.createElement(ChatContext.Provider, { value: fakeChat, children: withShare });
      const withComments = React.createElement(CommentsContext.Provider, { value: fakeComments, children: withChat });
      const likes = React.createElement(LikesContext.Provider, { value: fakeLikes, children: withComments });
      const actions = React.createElement(SaveActionProvider, { children: likes });
      const toasts = React.createElement(ToastProvider, { children: actions });
      const saved = React.createElement(SavedProvider, { store: memoryStore(), children: toasts });
      const cart = React.createElement(CartProvider, { store: cartStore ?? memoryStore(), children: saved });
      const profile = React.createElement(ProfileProvider, { store: memoryStore({ 'genres:v1': '1' }), children: cart });
      const { GestureHandlerRootView } = require('react-native-gesture-handler') as typeof import('react-native-gesture-handler');
      const root = React.createElement(GestureHandlerRootView, { style: { flex: 1 }, children: profile });
      return React.createElement(SettingsProvider, { initial: enSettings, store: memoryStore(), children: root });
    },
  });
}

import type { CartItem } from '../src/cart/cart';

export function item(appid: number, overrides: Partial<CartItem> = {}): CartItem {
  return { appid, name: 'Game', headerImage: '', addedAt: 0, priceAtAdd: null, carriedAt: null, updatedAt: 0, deleted: false, ...overrides };
}

import type { CartState } from '../src/cart/cart';
import type { CartRemote } from '../src/cart/cartRemote';
import { fingerprintOf, NOTHING, type Fingerprint } from '../src/sync/fingerprint';
import { timesOf, type Versioned } from '../src/sync/lww';

const printOf = (docs: Record<string, Versioned> | undefined): Fingerprint => fingerprintOf(timesOf(docs ?? {}));

interface FakeCartRemote extends CartRemote {
  /** Server-side carts by uid; push writes here. */
  data: Record<string, CartState>;
  /** Appids of each successful push, in order. */
  pushed: number[][];
  /** Uids of each full read, in order. */
  pulls: string[];
  /** Uids of each count-and-sum question, in order. */
  checks: string[];
  /** When true only the questions reject. */
  failCheck: boolean;
  /** When true every call rejects. */
  fail: boolean;
  /** When true every call never settles. */
  hang: boolean;
  /** Holds the next reads (questions and pulls) until the returned function is called. */
  pause(): () => void;
}

export function fakeCartRemote(initial: Record<string, CartState> = {}, opts: { fail?: boolean; hang?: boolean } = {}): FakeCartRemote {
  let gate: Promise<void> | null = null;
  const enter = async () => {
    if (remote.hang) await new Promise<never>(() => {});
    if (remote.fail) throw new Error('remote unavailable');
  };
  const remote: FakeCartRemote = {
    data: Object.fromEntries(Object.entries(initial).map(([uid, cart]) => [uid, { ...cart }])),
    pushed: [], pulls: [], checks: [], failCheck: false,
    fail: opts.fail ?? false,
    hang: opts.hang ?? false,
    pause() {
      let release: () => void = () => {};
      gate = new Promise<void>((r) => { release = () => { gate = null; r(); }; });
      return release;
    },
    async check(uid) {
      remote.checks.push(uid);
      if (gate) await gate;
      await enter();
      if (remote.failCheck) throw new Error('aggregation unavailable');
      return printOf(remote.data[uid]);
    },
    async pull(uid) {
      remote.pulls.push(uid);
      if (gate) await gate;
      await enter();
      return { docs: { ...(remote.data[uid] ?? {}) }, skipped: NOTHING };
    },
    async push(uid, items) {
      await enter();
      const cart = { ...(remote.data[uid] ?? {}) };
      for (const i of items) cart[String(i.appid)] = { ...i };
      remote.data[uid] = cart;
      remote.pushed.push(items.map((i) => i.appid));
    },
  };
  return remote;
}

import type { RemoteSettings } from '../src/settings/settings';
import type { SettingsRemote } from '../src/settings/settingsRemote';

interface FakeSettingsRemote extends SettingsRemote {
  /** Server-side user documents by uid. */
  data: Record<string, RemoteSettings>;
  /** Every successful save, in order. */
  saved: Array<{ uid: string; settings: Required<RemoteSettings> }>;
  /** Uids of each load, in order. */
  loads: string[];
  /** When true load rejects. */
  failLoad: boolean;
  /** When true save rejects. */
  failSave: boolean;
}

export function fakeSettingsRemote(initial: Record<string, RemoteSettings> = {}, opts: { failLoad?: boolean; failSave?: boolean } = {}): FakeSettingsRemote {
  const remote: FakeSettingsRemote = {
    data: { ...initial },
    saved: [], loads: [],
    failLoad: opts.failLoad ?? false,
    failSave: opts.failSave ?? false,
    async load(uid) {
      remote.loads.push(uid);
      if (remote.failLoad) throw new Error('remote unavailable');
      return remote.data[uid] ?? null;
    },
    async save(uid, s) {
      if (remote.failSave) throw new Error('remote unavailable');
      remote.data[uid] = { ...s };
      remote.saved.push({ uid, settings: { ...s } });
    },
  };
  return remote;
}

import type { Folder, SavedGame, SavedState } from '../src/saved/saved';
import type { SavedRemote } from '../src/saved/savedRemote';

interface FakeSavedRemote extends SavedRemote {
  /** Server-side saved state by uid; push writes here. */
  data: Record<string, SavedState>;
  /** Appids and folder ids of each successful push, in order. */
  pushed: Array<{ games: number[]; folders: string[] }>;
  /** Uids of each full read of the games, in order. */
  pulls: string[];
  /** Uids of each full read of the folders, in order. */
  folderPulls: string[];
  fail: boolean;
}

export function fakeSavedRemote(initial: Record<string, SavedState> = {}, opts: { fail?: boolean } = {}): FakeSavedRemote {
  const remote: FakeSavedRemote = {
    data: { ...initial },
    pushed: [], pulls: [], folderPulls: [],
    fail: opts.fail ?? false,
    async checkGames(uid) {
      if (remote.fail) throw new Error('remote unavailable');
      return printOf(remote.data[uid]?.games);
    },
    async checkFolders(uid) {
      if (remote.fail) throw new Error('remote unavailable');
      return printOf(remote.data[uid]?.folders);
    },
    async pullGames(uid) {
      remote.pulls.push(uid);
      if (remote.fail) throw new Error('remote unavailable');
      return { docs: { ...(remote.data[uid]?.games ?? {}) }, skipped: NOTHING };
    },
    async pullFolders(uid) {
      remote.folderPulls.push(uid);
      if (remote.fail) throw new Error('remote unavailable');
      return { docs: { ...(remote.data[uid]?.folders ?? {}) }, skipped: NOTHING };
    },
    async push(uid, p: { games: SavedGame[]; folders: Folder[] }) {
      if (remote.fail) throw new Error('remote unavailable');
      const s = remote.data[uid] ?? { games: {}, folders: {} };
      const games = { ...s.games };
      const folders = { ...s.folders };
      for (const g of p.games) games[String(g.appid)] = { ...g };
      for (const f of p.folders) folders[f.id] = { ...f };
      remote.data[uid] = { games, folders };
      remote.pushed.push({ games: p.games.map((g) => g.appid), folders: p.folders.map((f) => f.id) });
    },
  };
  return remote;
}

export function savedGame(appid: number, overrides: Partial<SavedGame> = {}): SavedGame {
  return { appid, name: 'Game', headerImage: '', savedAt: 0, folders: [], updatedAt: 0, deleted: false, ...overrides };
}

import type { IdentityRemote } from '../src/social/identityRemote';

export interface FakeIdentityRemote extends IdentityRemote {
  /** Reserved names by owner uid. */
  names: Record<string, string>;
  /** Calls in order, e.g. 'reserve:u1:juan'. */
  calls: string[];
  /** Names that become taken at the moment of the next reserve/rename (a race lost). */
  stealOnWrite: Set<string>;
}

export function fakeIdentityRemote(initial: Record<string, string> = {}): FakeIdentityRemote {
  const { UsernameTakenError } = require('../src/social/username') as typeof import('../src/social/username');
  const owners: Record<string, string> = { ...initial }; // name -> uid
  const remote: FakeIdentityRemote = {
    names: {},
    calls: [],
    stealOnWrite: new Set(),
    async isAvailable(name) { remote.calls.push(`available:${name}`); return owners[name] === undefined; },
    async loadProfile(uid) {
      remote.calls.push(`load:${uid}`);
      const name = Object.keys(owners).find((n) => owners[n] === uid);
      return name ? { username: name } : null;
    },
    async reserve(uid, name) {
      remote.calls.push(`reserve:${uid}:${name}`);
      if (remote.stealOnWrite.delete(name)) owners[name] = 'someone-else';
      if (owners[name] !== undefined) throw new UsernameTakenError();
      owners[name] = uid;
    },
    async rename(uid, from, to) {
      remote.calls.push(`rename:${uid}:${from}:${to}`);
      if (remote.stealOnWrite.delete(to)) owners[to] = 'someone-else';
      if (owners[to] !== undefined) throw new UsernameTakenError();
      delete owners[from];
      owners[to] = uid;
    },
  };
  Object.defineProperty(remote, 'names', { get: () => Object.fromEntries(Object.entries(owners).map(([n, u]) => [u, n])) });
  return remote;
}

import type { ChatMessage, ChatSummary } from '../src/social/chat';
import type { ChatRemote, OutgoingMessage } from '../src/social/chatRemote';

interface HeldCall { method: string; label: string; resolve(): void; reject(e: Error): void }

export interface FakeChatRemote extends ChatRemote {
  /** Calls in order, e.g. 'watchInbox:u1', 'send:u1_u2:u1_3:hello', 'markRead:u1_u2:u1'. */
  calls: string[];
  /** Methods whose next call fails as if offline (code 'unavailable'). */
  fail: Set<string>;
  /** Methods whose next send writes the message and then fails as if offline (a lost answer from the server). */
  failAfterWrite: Set<string>;
  /** Methods whose calls wait until released or refused. */
  hold: Set<string>;
  held: HeldCall[];
  /** seq[chatId][uid]: messages each person has sent. */
  seq: Record<string, Record<string, number>>;
  /** Messages written per chat: id -> content ('hello' or 'game:5'). */
  written: Record<string, Record<string, string>>;
  names: Record<string, string>;
  /** username -> uid */
  users: Record<string, string>;
  /** 'me>other' */
  blocks: Set<string>;
  /** Live listeners. */
  inboxListeners: Map<string, (chats: ChatSummary[]) => void>;
  messageListeners: Map<string, (msgs: ChatMessage[]) => void>;
  emitInbox(uid: string, chats: ChatSummary[]): void;
  /** Fails the live inbox listeners of `uid`, as Firestore does (e.g. a missing index). */
  failInbox(uid: string): void;
  emitMessages(chatId: string, msgs: ChatMessage[]): void;
  /** Fails the live message listeners of a chat. */
  failMessages(chatId: string): void;
  /** Settles the oldest held call of a method; wrap it in act(). */
  release(method: string): void;
  /** Rejects a held call; the error code defaults to 'unavailable'. */
  refuse(method: string, code?: string): void;
}

export function fakeChatRemote(init: { names?: Record<string, string>; seq?: Record<string, Record<string, number>> } = {}): FakeChatRemote {
  let subs = 0;
  const failure = (code: string) => Object.assign(new Error(code), { code });
  const run = <T,>(method: string, label: string, value: () => T): Promise<T> => {
    r.calls.push(label);
    if (r.fail.delete(method)) return Promise.reject(failure('unavailable'));
    if (!r.hold.has(method)) return Promise.resolve().then(value);
    return new Promise<T>((resolve, reject) => {
      r.held.push({ method, label, resolve: () => { try { resolve(value()); } catch (e) { reject(e as Error); } }, reject });
    });
  };
  const take = (method: string) => {
    const i = r.held.findIndex((h) => h.method === method);
    if (i < 0) throw new Error(`nothing held for ${method}`);
    return r.held.splice(i, 1)[0];
  };
  const inboxErrors = new Map<string, (e: unknown) => void>();
  const messageErrors = new Map<string, (e: unknown) => void>();
  const what = (m: OutgoingMessage) => (m.kind === 'text' ? m.text : `game:${m.game.appid}`);
  const r: FakeChatRemote = {
    calls: [], fail: new Set(), failAfterWrite: new Set(), hold: new Set(), held: [],
    seq: init.seq ?? {}, written: {}, names: init.names ?? {}, users: {}, blocks: new Set(),
    inboxListeners: new Map(), messageListeners: new Map(),
    watchInbox(uid, cb, onError) {
      r.calls.push(`watchInbox:${uid}`);
      const key = `${uid}#${(subs += 1)}`;
      r.inboxListeners.set(key, cb);
      inboxErrors.set(key, onError);
      return () => { r.calls.push(`unwatchInbox:${uid}`); r.inboxListeners.delete(key); inboxErrors.delete(key); };
    },
    watchMessages(chatId, cb, onError) {
      r.calls.push(`watchMessages:${chatId}`);
      const key = `${chatId}#${(subs += 1)}`;
      r.messageListeners.set(key, cb);
      messageErrors.set(key, onError);
      return () => { r.calls.push(`unwatchMessages:${chatId}`); r.messageListeners.delete(key); messageErrors.delete(key); };
    },
    emitInbox(uid, chats) {
      for (const [k, cb] of r.inboxListeners) if (k.startsWith(`${uid}#`)) cb(chats);
    },
    failInbox(uid) {
      for (const [k, onError] of inboxErrors) if (k.startsWith(`${uid}#`)) onError(failure('failed-precondition'));
    },
    emitMessages(chatId, msgs) {
      for (const [k, cb] of r.messageListeners) if (k.startsWith(`${chatId}#`)) cb(msgs);
    },
    failMessages(chatId) {
      for (const [k, onError] of messageErrors) if (k.startsWith(`${chatId}#`)) onError(failure('unavailable'));
    },
    olderMessages: (chatId, before) => run('olderMessages', `olderMessages:${chatId}:${before}`, () => []),
    send(chatId, uid, n, msg) {
      const mid = `${uid}_${n}`;
      const content = what(msg);
      return run('send', `send:${chatId}:${mid}:${content}`, () => {
        // Like the rules: the same message again is a duplicate; otherwise the number must be the previous one + 1.
        const done = (r.written[chatId] ??= {});
        if (done[mid] !== undefined) {
          if (done[mid] === content) return 'duplicate' as const;
          throw failure('permission-denied');
        }
        const seqs = (r.seq[chatId] ??= {});
        if (n !== (seqs[uid] ?? 0) + 1) throw failure('permission-denied');
        done[mid] = content;
        seqs[uid] = n;
        if (r.failAfterWrite.delete('send')) throw failure('unavailable');
        return 'sent' as const;
      });
    },
    markRead: (chatId, uid) => run('markRead', `markRead:${chatId}:${uid}`, () => undefined),
    chatSeq: (chatId, uid) => run('chatSeq', `chatSeq:${chatId}:${uid}`, () => r.seq[chatId]?.[uid] ?? 0),
    findUser: (name) => run('findUser', `findUser:${name}`, () => {
      const uid = r.users[name];
      return uid ? { uid, username: name } : null;
    }),
    profileName: (uid) => run('profileName', `profileName:${uid}`, () => r.names[uid] ?? null),
    block: (me, other) => run('block', `block:${me}:${other}`, () => { r.blocks.add(`${me}>${other}`); }),
    unblock: (me, other) => run('unblock', `unblock:${me}:${other}`, () => { r.blocks.delete(`${me}>${other}`); }),
    isBlocked: (me, other) => run('isBlocked', `isBlocked:${me}:${other}`, () => r.blocks.has(`${me}>${other}`)),
    blockedUsers: (me) => run('blockedUsers', `blockedUsers:${me}`, () => [...r.blocks].filter((b) => b.startsWith(`${me}>`)).map((b) => b.slice(me.length + 1))),
    release: (method) => take(method).resolve(),
    refuse: (method, code = 'unavailable') => take(method).reject(failure(code)),
  };
  return r;
}

/** A chat API without an account and with nothing in it, for tests that render screens without the real provider. */
export const fakeChat = {
  canChat: false,
  inbox: [] as ChatSummary[],
  inboxReady: true,
  inboxError: false,
  retryInbox: () => {},
  unread: false,
  nameOf: () => null,
  gone: () => false,
  requireAccount: () => false,
  findUser: async () => null,
  sendGame: async () => false,
  blocked: () => false,
  setBlocked: async () => {},
  hides: () => false,
};

/** A reports API of someone without an account, for tests that render screens without the real provider. */
export const fakeReports = {
  hidden: () => false,
  canReport: () => false,
  report: async () => false,
  moderator: false,
  checkModerator: () => {},
  list: async () => [],
  resolve: async () => {},
};

/**
 * Returns a function that tells the app the visible native modal finished closing (iOS `onDismiss`). The jest Modal
 * never does it, and it renders nothing once hidden, so grab it while the modal is still shown.
 */
export function modalDismisser(): () => Promise<void> {
  const { act, screen } = require('@testing-library/react-native') as typeof import('@testing-library/react-native');
  const handlers: (() => void)[] = [];
  const walk = (node: { type?: string; props?: Record<string, any>; children?: unknown[] }) => {
    if (node.type === 'Modal' && typeof node.props?.onDismiss === 'function') handlers.push(node.props.onDismiss);
    (node.children ?? []).forEach((c) => { if (typeof c === 'object' && c !== null) walk(c as typeof node); });
  };
  walk(screen.container as unknown as Parameters<typeof walk>[0]);
  return async () => { await act(async () => { handlers.forEach((fn) => fn()); }); };
}
