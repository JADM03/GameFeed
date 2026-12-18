import { screen } from '@testing-library/react-native';
import { renderWithSettings as render } from './helpers';
import { PausedControls } from '../src/components/PausedControls';

const flat = (el: { props: { style?: unknown } }) => Object.assign({}, ...[el.props.style].flat(Infinity).filter(Boolean)) as Record<string, unknown>;

test('the volume button sits above the centred play icon', async () => {
  await render(<PausedControls muted onToggleMute={jest.fn()} />);
  const button = flat(screen.getByTestId('paused-mute'));
  expect(button.position).toBe('absolute');
  expect(button.bottom).toBe('50%');
  expect(button.marginBottom as number).toBeGreaterThanOrEqual(32);
  expect(screen.getByTestId('play-icon')).toBeTruthy();
});
