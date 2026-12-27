import type { Language } from '../i18n/strings';

export const MAX_COMMENT = 500;
export const COMMENTS_PAGE = 20;
export const COMMENT_GAP_MS = 10_000;

export interface CommentItem {
  id: string;
  parent: string | null;
  uid: string;
  username: string;
  text: string;
  createdAt: number;
  likes: number;
  replies: number;
  deleted: boolean;
  /** How many people reported it; missing when nobody did or a moderator said it is fine. */
  reports?: number;
}

export interface CommentsPage {
  items: CommentItem[];
  cursor: unknown | null;
}

/** A text is valid when, once trimmed, it has 1 to MAX_COMMENT characters. */
export function validCommentText(text: string): boolean {
  const n = text.trim().length;
  return n >= 1 && n <= MAX_COMMENT;
}

/** Key of a like document: `{appid}_{cid}` for a comment, `{appid}_{cid}_{rid}` for a reply. */
export function commentLikeKey(appid: number, id: string, parent: string | null): string {
  return parent === null ? `${appid}_${id}` : `${appid}_${parent}_${id}`;
}

export function relativeTime(ms: number, now: number, lang: Language): string {
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 60) return lang === 'es' ? 'ahora' : 'now';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} d`;
  return new Date(ms).toLocaleDateString(lang, { day: 'numeric', month: 'short' });
}

/** Drops deleted comments that have no visible reply, so the thread shows no gaps. */
export function visibleComments(items: CommentItem[], repliesOf: (cid: string) => CommentItem[]): CommentItem[] {
  return items.filter((c) => {
    if (!c.deleted) return true;
    return c.replies > 0 || repliesOf(c.id).some((r) => !r.deleted);
  });
}

/** Start of the id of a comment that is still being sent. */
export const PENDING = 'pending:';
