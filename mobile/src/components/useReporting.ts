import { useReadySession } from '../auth/AuthProvider';
import { useCopy } from '../settings/SettingsProvider';
import { chatIdFor } from '../social/chat';
import { useChat } from '../social/ChatProvider';
import { REPORT_REASONS, type ReportTarget } from '../social/reports';
import { useReports } from '../social/ReportsProvider';
import { useMask } from '../social/useMask';
import type { MenuSpec } from './ActionMenu';
import { useToast } from './Toast';

/** Reporting and blocking, shared by the comments and the chat. `openMenu` shows a menu in the screen's own ActionMenu. */
export function useReporting(openMenu: (menu: MenuSpec) => void) {
  const copy = useCopy();
  const toast = useToast();
  const chat = useChat();
  const reports = useReports();
  const mask = useMask();
  const me = useReadySession()?.uid ?? '';

  const block = (author: string, username: string) => {
    if (!chat.requireAccount()) return;
    chat.setBlocked(chatIdFor(me, author), true).then(
      () => toast.show(copy.userBlocked(mask(username))),
      () => toast.show(copy.blockFailed),
    );
  };

  /** Asks for the reason, sends the report and then offers to block its author. */
  const report = (target: ReportTarget, leave?: () => void) => {
    if (!reports.canReport(leave)) return;
    openMenu({
      title: copy.reportTitle,
      actions: REPORT_REASONS.map((reason) => ({
        label: copy.reportReasons[reason],
        onPress: () => {
          void reports.report(target, reason).then((ok) => {
            if (!ok) toast.show(copy.reportFailed);
            else toast.show(copy.reportThanks, { label: copy.chatBlock, onPress: () => block(target.author, target.username) });
          });
        },
      })),
    });
  };
  return { report, block };
}
