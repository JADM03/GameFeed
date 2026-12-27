import { createContext, useContext } from 'react';
import type { ChatSummary, SharedGame } from './chat';
import type { ChatRemote, OutgoingMessage } from './chatRemote';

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
  /** True once it is known that this person has no account any more. */
  gone(uid: string): boolean;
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

/** What belongs to one signed-in session across conversations. */
export interface ChatScope {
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

export interface ChatInternals {
  remote(): ChatRemote;
  now(): number;
  scope(): ChatScope;
  /** The registered uid that can chat, else null. */
  uid: string | null;
  sessionKey: string;
  active: boolean;
  /** The next number if it is already known (reserving it), else null. */
  takeN(scope: ChatScope, chatId: string): number | null;
  reserveN(scope: ChatScope, chatId: string, uid: string): Promise<number>;
  /**
   * Waits out the gap since the last attempt in the chat, then writes. A rejection drops the chat's number, so the next
   * message reads it again (it may be stale: another device, or an answer lost after the write).
   */
  write(scope: ChatScope, chatId: string, uid: string, n: number, msg: OutgoingMessage): Promise<'sent' | 'duplicate'>;
}

export const ChatContext = createContext<ChatApi | null>(null);
/** What the provider shares with the open conversation (useConversation), not with the screens. */
export const InternalContext = createContext<ChatInternals | null>(null);

/** Whether the chat's id names this account. */
export const isMember = (chatId: string, uid: string) => chatId.split('_').includes(uid);

export function useChat(): ChatApi {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error('useChat must be used inside <ChatProvider>');
  return ctx;
}
