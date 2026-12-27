import { getFirebase } from '../firebase/app';
import { firestore } from '../firebase/firestore';
import {
  groupReports, reportFromDoc, targetKey, type CommentReport, type Report, type ReportGroup, type ReportReason,
  type ReportTarget,
} from './reports';

/** Reports a moderator reads at once. */
const REPORTS_PAGE = 50;

export interface ReportsRemote {
  /** Rejects when it was already reported by this person, or what was reported is gone. */
  report(uid: string, target: ReportTarget, reason: ReportReason): Promise<void>;
  isModerator(uid: string): Promise<boolean>;
  /** Moderators only. */
  list(): Promise<ReportGroup[]>;
  /** Moderators only. Drops the reports; `erase` deletes the comment first, else it is marked as fine. */
  resolve(group: ReportGroup, erase: boolean): Promise<void>;
}

/** Firestore adapter; Firebase is only loaded when one of its methods runs. */
export function firestoreReportsRemote(): ReportsRemote {
  const commentOf = (t: CommentReport) => {
    const { doc } = firestore();
    const { db } = getFirebase();
    return t.rid === ''
      ? doc(db, 'games', String(t.appid), 'comments', t.cid)
      : doc(db, 'games', String(t.appid), 'comments', t.cid, 'replies', t.rid);
  };
  return {
    async report(uid, target, reason) {
      const { doc, getDoc, increment, serverTimestamp, writeBatch } = firestore();
      const { db } = getFirebase();
      const batch = writeBatch(db);
      const data: Record<string, unknown> = { ...target, reason, by: uid, createdAt: serverTimestamp() };
      if (target.kind === 'comment') {
        batch.update(commentOf(target), { reports: increment(1) });
      } else {
        // A message does not carry a name, and the one on screen may be from before a rename.
        data.username = ((await getDoc(doc(db, 'profiles', target.author))).data() as { username?: unknown } | undefined)?.username ?? '';
      }
      batch.set(doc(db, 'reports', `${targetKey(target)}__${uid}`), data);
      await batch.commit();
    },
    async isModerator(uid) {
      const { doc, getDoc } = firestore();
      return (await getDoc(doc(getFirebase().db, 'moderators', uid))).exists();
    },
    async list() {
      const { collection, getDocs, limit, orderBy, query } = firestore();
      const snap = await getDocs(query(collection(getFirebase().db, 'reports'), orderBy('createdAt', 'desc'), limit(REPORTS_PAGE)));
      return groupReports(snap.docs.map((d) => reportFromDoc(d.id, d.data())).filter((r): r is Report => r !== null));
    },
    async resolve({ target, ids }, erase) {
      const { doc, increment, runTransaction } = firestore();
      const { db } = getFirebase();
      await runTransaction(db, async (tx) => {
        if (target.kind === 'comment') {
          const ref = commentOf(target);
          const snap = await tx.get(ref);
          // Its author may have deleted it meanwhile: then only the reports are left.
          if (snap.exists() && (snap.data() as { deleted?: unknown }).deleted === false) {
            if (erase) {
              tx.update(ref, { deleted: true, text: '' });
              tx.update(doc(db, 'commentCounts', String(target.appid)), { count: increment(-1) });
              if (target.rid !== '') tx.update(commentOf({ ...target, rid: '' }), { replies: increment(-1) });
            } else {
              tx.update(ref, { reviewed: true });
            }
          }
        }
        for (const id of ids) tx.delete(doc(db, 'reports', id));
      });
    },
  };
}
