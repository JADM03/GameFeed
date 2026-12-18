import { screen } from '@testing-library/react-native';
import { TextPrompt } from '../src/components/TextPrompt';
import { UsernamePrompt } from '../src/components/UsernamePrompt';
import { renderWithSettings as render } from './helpers';
import { OverlayProbe, overlayOpen } from './OverlayProbe';

test('a visible username prompt counts as an open overlay, and hiding it releases it', async () => {
  const ui = (visible: boolean) => (
    <><OverlayProbe /><UsernamePrompt visible={visible} title="Name" isAvailable={async () => true} onSubmit={async () => {}} onCancel={() => {}} /></>
  );
  await render(ui(false));
  expect(overlayOpen()).toBe(false);
  await screen.rerender(ui(true));
  expect(overlayOpen()).toBe(true);
  await screen.rerender(ui(false));
  expect(overlayOpen()).toBe(false);
});

test('a visible text prompt counts as an open overlay, and hiding it releases it', async () => {
  const ui = (visible: boolean) => <><OverlayProbe /><TextPrompt visible={visible} title="Name" onSubmit={() => {}} onCancel={() => {}} /></>;
  await render(ui(false));
  expect(overlayOpen()).toBe(false);
  await screen.rerender(ui(true));
  expect(overlayOpen()).toBe(true);
  await screen.rerender(ui(false));
  expect(overlayOpen()).toBe(false);
});
