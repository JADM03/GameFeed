export const MAX_MESSAGE = 1000;
export const MESSAGE_GAP_MS = 1000;
export const CHAT_PAGE = 30;
export const READ_THROTTLE_MS = 5000;

export interface SharedGame {
  appid: number;
  name: string;
  image: string;
}

/** Only Steam's image servers (the same check as the rules): any other address would see who opens the chat. */
export function isSteamImage(url: string | undefined): url is string {
  return url !== undefined && /^https:\/\/([a-z0-9-]+\.)+steamstatic\.com\/.+/.test(url);
}

export interface ChatMessage {
  id: string;
  from: string;
  kind: 'text' | 'game';
  text: string;
  game: SharedGame | null;
  createdAt: number;
  status?: 'sending' | 'failed';
}

export interface ChatSummary {
  id: string;
  other: string;
  lastText: string;
  lastKind: 'text' | 'game';
  lastFrom: string;
  lastAt: number;
  /** My own read mark (ms, 0 if none). */
  readAt: number;
  /** How many messages I have sent in this chat. */
  seq: number;
}

/** Conversation id: the smaller uid, an underscore and the larger one. */
export function chatIdFor(a: string, b: string): string {
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

/** The other uid of a chat id. */
export function otherMember(chatId: string, me: string): string {
  const [a, b] = chatId.split('_');
  return a === me ? (b ?? '') : (a ?? '');
}

/** 1 to 1000 characters once trimmed. */
export function validMessageText(text: string): boolean {
  const n = text.trim().length;
  return n >= 1 && n <= MAX_MESSAGE;
}

export function isUnread(c: ChatSummary, me: string): boolean {
  return c.lastFrom !== me && c.lastAt > c.readAt;
}

/** A well-formed chat id (exactly two uids) that includes `me`. */
export function isChatMember(chatId: string, me: string): boolean {
  const parts = chatId.split('_');
  return me !== '' && parts.length === 2 && parts[0] !== '' && parts[1] !== '' && parts.includes(me);
}
