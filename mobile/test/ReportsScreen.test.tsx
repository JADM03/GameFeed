import { act, fireEvent, screen } from '@testing-library/react-native';
import ReportsScreen from '../app/reports';
import { en as copy } from '../src/i18n/strings';
import type { ReportGroup } from '../src/social/reports';
import { fakeReports, renderWithSettings as render } from './helpers';

let mockReports: Record<string, any>;
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), replace: jest.fn(), canGoBack: () => true }) }));
jest.mock('../src/social/ReportsProvider', () => ({ ...jest.requireActual('../src/social/ReportsProvider'), useReports: () => mockReports }));

const comment: ReportGroup = {
  key: 'c_7_A_1', ids: ['1', '2'], last: Date.now(), reasons: [{ reason: 'abuse', count: 2 }],
  target: { kind: 'comment', appid: 7, cid: 'A_1', rid: '', author: 'uidA', username: 'ana', text: 'eres un subnormal' },
};
const message: ReportGroup = {
  key: 'm_A_B_A_1', ids: ['3'], last: Date.now(), reasons: [{ reason: 'spam', count: 1 }],
  target: { kind: 'message', chatId: 'A_B', mid: 'A_1', author: 'uidB', username: 'beto', text: 'compra ya' },
};

beforeEach(() => { mockReports = { ...fakeReports, moderator: true, list: jest.fn(async () => [comment, message]), resolve: jest.fn(async () => {}) }; });

test('shows what was written uncovered, its author, reasons and kind', async () => {
  await render(<ReportsScreen />);
  expect(await screen.findByText('eres un subnormal')).toBeTruthy();
  expect(screen.getByText('@ana')).toBeTruthy();
  expect(screen.getByText('uidA')).toBeTruthy();
  expect(screen.getByText(`${copy.reportReasons.abuse} × 2`)).toBeTruthy();
  expect(screen.getByText(copy.reportReasons.spam)).toBeTruthy();
  expect(screen.getByText(copy.reportKindMessage)).toBeTruthy();
});

test('deleting asks first, then removes it from the list', async () => {
  await render(<ReportsScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: copy.reportErase }));
  expect(mockReports.resolve).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText(copy.deleteComment));
  expect(mockReports.resolve).toHaveBeenCalledWith(comment, true);
  await act(async () => {});
  expect(screen.queryByText('eres un subnormal')).toBeNull();
  expect(screen.getByText('compra ya')).toBeTruthy();
});

test('a comment can be marked as fine; a message can only be dismissed', async () => {
  await render(<ReportsScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: copy.reportKeep }));
  expect(mockReports.resolve).toHaveBeenLastCalledWith(comment, false);
  await fireEvent.press(screen.getByRole('button', { name: copy.reportDismiss }));
  expect(mockReports.resolve).toHaveBeenLastCalledWith(message, false);
  expect(await screen.findByText(copy.reportsEmpty)).toBeTruthy();
});

test('if it cannot be resolved it stays, with a notice', async () => {
  mockReports.resolve = jest.fn(async () => { throw new Error('offline'); });
  await render(<ReportsScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: copy.reportKeep }));
  await act(async () => {});
  expect(screen.getByText('eres un subnormal')).toBeTruthy();
  expect(screen.getByText(copy.reportResolveFailed)).toBeTruthy();
});

test('a load error can be retried', async () => {
  mockReports.list = jest.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue([message]);
  await render(<ReportsScreen />);
  await fireEvent.press(await screen.findByRole('button', { name: copy.retry }));
  expect(await screen.findByText('compra ya')).toBeTruthy();
});
