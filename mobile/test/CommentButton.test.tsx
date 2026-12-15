import { Ionicons } from '@expo/vector-icons';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { CommentButton } from '../src/components/CommentButton';
import { en } from '../src/i18n/strings';
import { CommentsContext, type CommentsApi, type CommentTarget } from '../src/social/CommentsProvider';
import { SettingsProvider } from '../src/settings/SettingsProvider';
import { enSettings, memoryStore } from './helpers';

const g: CommentTarget = { appid: 9, name: 'Hades', comments: 1234 };

async function setup(count: number | null, variant?: 'rail' | 'row') {
  const open = jest.fn();
  const api: CommentsApi = { open, close: jest.fn(), target: null, countFor: () => count };
  await render(
    <SettingsProvider initial={enSettings} store={memoryStore()}>
      <CommentsContext.Provider value={api}><CommentButton game={g} variant={variant} /></CommentsContext.Provider>
    </SettingsProvider>,
  );
  return open;
}
const glyph = (name: keyof typeof Ionicons.glyphMap) => String.fromCodePoint(Number(Ionicons.glyphMap[name]));

test('rail: outline bubble with the formatted count; pressing opens the sheet for the game', async () => {
  const open = await setup(1234);
  expect(JSON.stringify(screen.toJSON())).toContain(glyph('chatbubble-outline'));
  expect(screen.getByText('1.2K')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(en.comments));
  expect(open).toHaveBeenCalledWith(g);
});

test('rail: no number when the count is unknown', async () => {
  await setup(null);
  expect(screen.queryByText(/\d/)).toBeNull();
  expect(screen.getByLabelText(en.comments)).toBeTruthy();
});

test('row: label with the count in parentheses, or just the label when unknown', async () => {
  await setup(1234, 'row');
  expect(screen.getByText(`${en.comments} (1.2K)`)).toBeTruthy();
});

test('row without a number shows only the label', async () => {
  await setup(null, 'row');
  expect(screen.getByText(en.comments)).toBeTruthy();
});
