import { getFirebase } from '../firebase/app';
import { CHAT_PAGE, otherMember, type ChatMessage, type ChatSummary, type SharedGame } from './chat';

export type OutgoingMessage = { kind: 'text'; text: string } | { kind: 'game'; game: SharedGame };

export interface ChatRemote {
  watchInbox(uid: string, cb: (chats: ChatSummary[]) => void, onError: (e: unknown) => void): () => void;
  /** The last CHAT_PAGE messages, oldest first. */
  watchMessages(chatId: string, uid: string, cb: (msgs: ChatMessage[]) => void, onError: (e: unknown) => void): () => void;
  /** Up to CHAT_PAGE messages older than `before` (ms), oldest first. */
  olderMessages(chatId: string, before: number): Promise<ChatMessage[]>;
  send(chatId: string, uid: string, n: number, msg: OutgoingMessage): Promise<'sent' | 'duplicate'>;
  markRead(chatId: string, uid: string): Promise<void>;
  /** How many messages `uid` has sent in the chat; 0 if it does not exist. */
  chatSeq(chatId: string, uid: string): Promise<number>;
  findUser(username: string): Promise<{ uid: string; username: string } | null>;
  profileName(uid: string): Promise<string | null>;
  block(me: string, other: string): Promise<void>;
  unblock(me: string, other: string): Promise<void>;
  isBlocked(me: string, other: string): Promise<boolean>;
  /** Everyone `me` has blocked. */
  blockedUsers(me: string): Promise<string[]>;
}

function millis(v: unknown): number | null {
  if (typeof v === 'object' && v !== null && typeof (v as { toMillis?: unknown }).toMillis === 'function') {
    const n = (v as { toMillis(): number }).toMillis();
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asGame(v: unknown): SharedGame | null {
  if (typeof v !== 'object' || v === null) return null;
  const g = v as Record<string, unknown>;
  if (typeof g.appid !== 'number' || typeof g.name !== 'string' || typeof g.image !== 'string') return null;
  return { appid: g.appid, name: g.name, image: g.image };
}

/** Builds messages from pulled documents, dropping those without the contract fields. Keeps the order given. */
export function messagesFromDocs(docs: { id: string; data: unknown }[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const { id, data } of docs) {
    if (typeof data !== 'object' || data === null) continue;
    const d = data as Record<string, unknown>;
    const createdAt = millis(d.createdAt);
    if (typeof d.from !== 'string' || typeof d.text !== 'string' || createdAt === null) continue;
    if (d.kind === 'text') {
      out.push({ id, from: d.from, kind: 'text', text: d.text, game: null, createdAt });
    } else if (d.kind === 'game') {
      const game = asGame(d.game);
      if (game) out.push({ id, from: d.from, kind: 'game', text: '', game, createdAt });
    }
  }
  return out;
}

function mapEntry(v: unknown, key: string): unknown {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>)[key] : undefined;
}

/** Builds inbox rows for `me` from chat documents, dropping malformed ones. Keeps the order given. */
export function summariesFromDocs(docs: { id: string; data: unknown }[], me: string): ChatSummary[] {
  const out: ChatSummary[] = [];
  for (const { id, data } of docs) {
    if (typeof data !== 'object' || data === null) continue;
    const d = data as Record<string, unknown>;
    const lastAt = millis(d.lastAt);
    if (
      typeof d.lastText !== 'string' || typeof d.lastFrom !== 'string' || lastAt === null ||
      (d.lastKind !== 'text' && d.lastKind !== 'game')
    ) continue;
    const readAt = millis(mapEntry(d.readAt, me)) ?? 0;
    const seq = mapEntry(d.seq, me);
    out.push({
      id, other: otherMember(id, me), lastText: d.lastText, lastKind: d.lastKind, lastFrom: d.lastFrom,
      lastAt, readAt, seq: typeof seq === 'number' ? seq : 0,
    });
  }
  return out;
}

const isDenied = (e: unknown) => (e as { code?: unknown } | null)?.code === 'permission-denied';

/** Firestore adapter; Firebase is only loaded when one of its methods runs. */
export function firestoreChatRemote(): ChatRemote {
  const fs = () => require('firebase/firestore') as typeof import('firebase/firestore');
  const read = (snap: { docs: { id: string; data(o?: { serverTimestamps: 'estimate' }): unknown }[] }) =>
    snap.docs.map((d) => ({ id: d.id, data: d.data({ serverTimestamps: 'estimate' }) }));

  return {
    watchInbox(uid, cb, onError) {
      const { collection, limit, onSnapshot, orderBy, query, where } = fs();
      const q = query(
        collection(getFirebase().db, 'chats'),
        where('members', 'array-contains', uid), orderBy('lastAt', 'desc'), limit(CHAT_PAGE),
      );
      return onSnapshot(q, (snap) => cb(summariesFromDocs(read(snap), uid)), onError);
    },
    watchMessages(chatId, _uid, cb, onError) {
      const { collection, limit, onSnapshot, orderBy, query } = fs();
      const q = query(collection(getFirebase().db, 'chats', chatId, 'messages'), orderBy('createdAt', 'desc'), limit(CHAT_PAGE));
      // Firestore shows a batch locally before the server answers and takes it back if the server refuses it, so only
      // confirmed messages count; the app already shows its own while they are sent. Metadata changes are included so the
      // confirmation always arrives.
      return onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snap) => cb(messagesFromDocs(read({ docs: snap.docs.filter((d) => !d.metadata.hasPendingWrites) })).reverse()),
        onError,
      );
    },
    async olderMessages(chatId, before) {
      const { Timestamp, collection, getDocs, limit, orderBy, query, where } = fs();
      const q = query(
        collection(getFirebase().db, 'chats', chatId, 'messages'),
        where('createdAt', '<', Timestamp.fromMillis(before)), orderBy('createdAt', 'desc'), limit(CHAT_PAGE),
      );
      return messagesFromDocs(read(await getDocs(q))).reverse();
    },
    async send(chatId, uid, n, msg) {
      const { doc, getDoc, serverTimestamp, writeBatch } = fs();
      const { db } = getFirebase();
      const mid = `${uid}_${n}`;
      const msgRef = doc(db, 'chats', chatId, 'messages', mid);
      const chatRef = doc(db, 'chats', chatId);
      const text = msg.kind === 'text' ? msg.text.trim() : '';
      const game = msg.kind === 'game' ? { appid: msg.game.appid, name: msg.game.name, image: msg.game.image } : null;
      const message = { from: uid, kind: msg.kind, text, game, createdAt: serverTimestamp() };
      const chatExists = (await getDoc(chatRef)).exists();

      const commit = async (withCreate: boolean) => {
        const batch = writeBatch(db);
        batch.set(msgRef, message);
        batch.set(
          chatRef,
          {
            seq: { [uid]: n },
            lastMid: mid,
            lastText: game ? game.name : text,
            lastKind: msg.kind,
            lastFrom: uid,
            lastAt: serverTimestamp(),
            sentAt: { [uid]: serverTimestamp() },
            ...(withCreate ? { members: chatId.split('_').sort(), createdAt: serverTimestamp() } : {}),
          },
          { merge: true },
        );
        await batch.commit();
      };

      const withCreate = !chatExists;
      try {
        await commit(withCreate);
        return 'sent';
      } catch (e) {
        if (!isDenied(e)) throw e;
        const existing = await getDoc(msgRef);
        if (existing.exists()) {
          const d = existing.data() as Record<string, unknown>;
          const g = asGame(d.game);
          const same = d.from === uid && d.kind === msg.kind && d.text === text &&
            (game ? g !== null && g.appid === game.appid && g.name === game.name && g.image === game.image : d.game == null);
          if (same) return 'duplicate';
          throw e;
        }
        if (withCreate && (await getDoc(chatRef)).exists()) {
          await commit(false);
          return 'sent';
        }
        throw e;
      }
    },
    async markRead(chatId, uid) {
      const { doc, serverTimestamp, setDoc } = fs();
      await setDoc(doc(getFirebase().db, 'chats', chatId), { readAt: { [uid]: serverTimestamp() } }, { merge: true });
    },
    async chatSeq(chatId, uid) {
      const { doc, getDoc } = fs();
      const snap = await getDoc(doc(getFirebase().db, 'chats', chatId));
      if (!snap.exists()) return 0;
      const n = mapEntry((snap.data() as { seq?: unknown }).seq, uid);
      return typeof n === 'number' ? n : 0;
    },
    async findUser(username) {
      const { doc, getDoc } = fs();
      const name = username.trim().replace(/^@/, '').toLowerCase();
      if (!name) return null;
      const snap = await getDoc(doc(getFirebase().db, 'usernames', name));
      if (!snap.exists()) return null;
      const uid = (snap.data() as { uid?: unknown }).uid;
      return typeof uid === 'string' ? { uid, username: name } : null;
    },
    async profileName(uid) {
      const { doc, getDoc } = fs();
      const snap = await getDoc(doc(getFirebase().db, 'profiles', uid));
      if (!snap.exists()) return null;
      const name = (snap.data() as { username?: unknown }).username;
      return typeof name === 'string' ? name : null;
    },
    async block(me, other) {
      const { doc, serverTimestamp, setDoc } = fs();
      await setDoc(doc(getFirebase().db, 'users', me, 'blocks', other), { blockedAt: serverTimestamp() });
    },
    async unblock(me, other) {
      const { deleteDoc, doc } = fs();
      await deleteDoc(doc(getFirebase().db, 'users', me, 'blocks', other));
    },
    async isBlocked(me, other) {
      const { doc, getDoc } = fs();
      return (await getDoc(doc(getFirebase().db, 'users', me, 'blocks', other))).exists();
    },
    async blockedUsers(me) {
      const { collection, getDocs } = fs();
      return (await getDocs(collection(getFirebase().db, 'users', me, 'blocks'))).docs.map((d) => d.id);
    },
  };
}
