import { screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { useAnyOverlayOpen } from '../src/feed/overlays';

/** Shows whether the app thinks a sheet, dialog or prompt is open; read it with overlayOpen(). */
export function OverlayProbe() {
  return <Text testID="overlay-probe">{useAnyOverlayOpen() ? 'open' : 'closed'}</Text>;
}

export const overlayOpen = () => screen.getByTestId('overlay-probe').props.children === 'open';
