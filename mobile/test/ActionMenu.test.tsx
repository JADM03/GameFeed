import { act, fireEvent, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { ActionMenu, type MenuSpec } from '../src/components/ActionMenu';
import { modalDismisser, renderWithSettings as render } from './helpers';

const spec = (onNow: () => void, onLater: () => void): MenuSpec => ({
  title: 'Menu',
  actions: [{ label: 'Now', onPress: onNow }, { label: 'Later', onPress: onLater, afterDismiss: true }],
});

afterEach(() => { Platform.OS = 'ios'; });

test('an ordinary action closes the menu and runs right away', async () => {
  const onNow = jest.fn();
  const onClose = jest.fn();
  await render(<ActionMenu menu={spec(onNow, jest.fn())} onClose={onClose} />);
  await fireEvent.press(screen.getByLabelText('Now'));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onNow).toHaveBeenCalledTimes(1);
});

test('on iOS an afterDismiss action runs once, only when the modal is dismissed', async () => {
  Platform.OS = 'ios';
  const onLater = jest.fn();
  const onClose = jest.fn();
  await render(<ActionMenu menu={spec(jest.fn(), onLater)} onClose={onClose} />);
  const dismissed = modalDismisser();
  await fireEvent.press(screen.getByLabelText('Later'));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onLater).not.toHaveBeenCalled();
  await dismissed();
  expect(onLater).toHaveBeenCalledTimes(1);
  await dismissed();
  expect(onLater).toHaveBeenCalledTimes(1);
});

test('a dismissal without a chosen action does nothing', async () => {
  Platform.OS = 'ios';
  const onLater = jest.fn();
  await render(<ActionMenu menu={spec(jest.fn(), onLater)} onClose={jest.fn()} />);
  await modalDismisser()();
  expect(onLater).not.toHaveBeenCalled();
});

test('on Android an afterDismiss action runs right after the close', async () => {
  Platform.OS = 'android';
  const onLater = jest.fn();
  const onClose = jest.fn();
  await render(<ActionMenu menu={spec(jest.fn(), onLater)} onClose={onClose} />);
  await fireEvent.press(screen.getByLabelText('Later'));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onLater).toHaveBeenCalledTimes(1);
});
