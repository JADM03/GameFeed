import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { useCart } from '../src/cart/CartProvider';
import { CartButton } from '../src/components/CartButton';
import { en as copy } from '../src/i18n/strings';
import { game, renderWithSettings as render } from './helpers';

const g = game({ appid: 3, name: 'Cart Game' });
const price = { initial: 1000, final: 1000, discountPercent: 0, formatted: '$10.00' };

function Count() { return <Text testID="count">{String(useCart().count)}</Text>; }

test('adds once and then says it is already in the cart', async () => {
  await render(<><CartButton game={g} price={price} currency="USD" /><Count /></>);
  expect(screen.getByTestId('count').props.children).toBe('0');
  await fireEvent.press(screen.getByLabelText(copy.addToCart));
  expect(screen.getByTestId('count').props.children).toBe('1');
  expect(screen.queryByText(copy.alreadyInCart)).toBeNull();
  await fireEvent.press(screen.getByLabelText(copy.inCart));
  expect(screen.getByText(copy.alreadyInCart)).toBeTruthy();
  expect(screen.getByTestId('count').props.children).toBe('1');
});
