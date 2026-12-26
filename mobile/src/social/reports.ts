export const REPORT_REASONS = ['spam', 'abuse', 'sexual', 'name', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** Reports from different people that fold a comment for everyone. */
export const REPORTS_TO_FOLD = 3;

/** What was written and by whom: the rules check it against the real comment or message. */
interface Written { author: string; username: string; text: string }
/** `rid` is '' for a comment and the reply's id for a reply to `cid`. */
export interface CommentReport extends Written { kind: 'comment'; appid: number; cid: string; rid: string }
export interface MessageReport extends Written { kind: 'message'; chatId: string; mid: string }
export type ReportTarget = CommentReport | MessageReport;

export interface Report { id: string; target: ReportTarget; reason: ReportReason; createdAt: number }

/** Every report of one comment or message. */
export interface ReportGroup {
  key: string;
  target: ReportTarget;
  /** Report documents to delete once dealt with. */
  ids: string[];
  reasons: { reason: ReportReason; count: number }[];
  last: number;
}

export const commentKey = (appid: number, cid: string, rid: string) => `c_${appid}_${cid}${rid === '' ? '' : `_${rid}`}`;
export const messageKey = (chatId: string, mid: string) => `m_${chatId}_${mid}`;

/** The start of the report's id; the reporter's uid follows it (`{key}__{uid}`). */
export function targetKey(t: ReportTarget): string {
  return t.kind === 'comment' ? commentKey(t.appid, t.cid, t.rid) : messageKey(t.chatId, t.mid);
}

function millis(v: unknown): number | null {
  if (typeof v !== 'object' || v === null || typeof (v as { toMillis?: unknown }).toMillis !== 'function') return null;
  const n = (v as { toMillis(): number }).toMillis();
  return Number.isFinite(n) ? n : null;
}

/** null when the document is not a report as the rules define it. */
export function reportFromDoc(id: string, data: unknown): Report | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  const createdAt = millis(d.createdAt);
  const reason = REPORT_REASONS.find((r) => r === d.reason);
  const { author, username, text } = d;
  if (createdAt === null || reason === undefined || typeof author !== 'string' || typeof username !== 'string' || typeof text !== 'string') return null;
  if (d.kind === 'comment' && typeof d.appid === 'number' && typeof d.cid === 'string' && typeof d.rid === 'string') {
    return { id, target: { kind: 'comment', appid: d.appid, cid: d.cid, rid: d.rid, author, username, text }, reason, createdAt };
  }
  if (d.kind === 'message' && typeof d.chatId === 'string' && typeof d.mid === 'string') {
    return { id, target: { kind: 'message', chatId: d.chatId, mid: d.mid, author, username, text }, reason, createdAt };
  }
  return null;
}

/** One entry per comment or message, the most reported first and then the newest. */
export function groupReports(reports: Report[]): ReportGroup[] {
  const groups = new Map<string, ReportGroup>();
  for (const r of reports) {
    const key = targetKey(r.target);
    const g = groups.get(key) ?? { key, target: r.target, ids: [], reasons: [], last: 0 };
    groups.set(key, g);
    g.ids.push(r.id);
    g.last = Math.max(g.last, r.createdAt);
    const known = g.reasons.find((x) => x.reason === r.reason);
    if (known) known.count += 1; else g.reasons.push({ reason: r.reason, count: 1 });
  }
  return [...groups.values()].sort((a, b) => b.ids.length - a.ids.length || b.last - a.last);
}
