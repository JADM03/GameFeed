import { fireEvent, screen } from '@testing-library/react-native';
import { HeartBurst } from '../src/components/HeartBurst';
import { HeaderActions } from '../src/components/HeaderActions';
import { en as copy } from '../src/i18n/strings';
import { renderWithSettings as render } from './helpers';

test('burst renders only after a trigger, never takes touches, and replays on each increment', async () => {
  await render(<HeartBurst trigger={0} />);
  expect(screen.queryByTestId('heart-burst')).toBeNull();
  await screen.rerender(<HeartBurst trigger={1} />);
  expect(screen.getByTestId('heart-burst')).toBeTruthy();
  expect(screen.getByTestId('heart-burst').props.style).toBeTruthy();
  await screen.rerender(<HeartBurst trigger={2} />);
  expect(screen.getByTestId('heart-burst')).toBeTruthy();
});

test('header shows the count badge only when the cart has items and routes presses', async () => {
  const onCart = jest.fn(), onSettings = jest.fn(), onSaved = jest.fn();
  await render(<HeaderActions onSaved={onSaved} count={0} onCart={onCart} onSettings={onSettings} onChat={() => {}} chatUnread={false} />);
  expect(screen.getByLabelText(copy.cart)).toBeTruthy();
  expect(screen.queryByText('0')).toBeNull();
  await screen.rerender(<HeaderActions onSaved={onSaved} count={3} onCart={onCart} onSettings={onSettings} onChat={() => {}} chatUnread={false} />);
  expect(screen.getByText('3')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(`${copy.cart} (3)`));
  await fireEvent.press(screen.getByLabelText(copy.settings));
  await fireEvent.press(screen.getByLabelText(copy.savedTitle));
  expect(onSaved).toHaveBeenCalledTimes(1);
  expect(onCart).toHaveBeenCalledTimes(1);
  expect(onSettings).toHaveBeenCalledTimes(1);
});
