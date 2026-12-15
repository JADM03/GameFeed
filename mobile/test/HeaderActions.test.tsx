import { fireEvent, screen } from '@testing-library/react-native';
import { HeaderActions } from '../src/components/HeaderActions';
import { en as copy } from '../src/i18n/strings';
import { renderWithSettings as render } from './helpers';

const base = { count: 0, onSaved: jest.fn(), onCart: jest.fn(), onSettings: jest.fn() };

test('the chat icon is labelled, routes the press and shows a dot only with unread messages', async () => {
  const onChat = jest.fn();
  await render(<HeaderActions {...base} onChat={onChat} chatUnread={false} />);
  expect(screen.queryByTestId('chat-unread-dot')).toBeNull();
  await fireEvent.press(screen.getByLabelText(copy.chatTitle));
  expect(onChat).toHaveBeenCalledTimes(1);
  await screen.rerender(<HeaderActions {...base} onChat={onChat} chatUnread />);
  expect(screen.getByTestId('chat-unread-dot')).toBeTruthy();
  expect(screen.getByLabelText(`${copy.chatTitle}, ${copy.chatUnreadLabel}`)).toBeTruthy();
});
