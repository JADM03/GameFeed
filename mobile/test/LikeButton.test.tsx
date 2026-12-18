import { Ionicons } from '@expo/vector-icons';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { LikeButton } from '../src/components/LikeButton';
import { en, es } from '../src/i18n/strings';
import { LikesContext, type LikesApi } from '../src/social/LikesProvider';
import { SettingsProvider } from '../src/settings/SettingsProvider';
import { enSettings, game, memoryStore } from './helpers';

const g = game({ appid: 9, name: 'Hades', likes: 1234 });

async function setup(liked: boolean, language: 'en' | 'es' = 'en', filled?: boolean) {
  const toggle = jest.fn();
  const api: LikesApi = { isLiked: () => liked, count: (x) => (x.likes ?? 0) + (liked ? 1 : 0), toggle };
  await render(
    <SettingsProvider initial={{ ...enSettings, language }} store={memoryStore()}>
      <LikesContext.Provider value={api}><LikeButton game={g} filled={filled} /></LikesContext.Provider>
    </SettingsProvider>,
  );
  return toggle;
}
// The icon renders its glyph character, colored by its style.
const glyph = (name: keyof typeof Ionicons.glyphMap) => String.fromCodePoint(Number(Ionicons.glyphMap[name]));
const icon = () => {
  const json = JSON.stringify(screen.toJSON());
  return { glyph: /"children":\["(.)"\]/u.exec(json)?.[1], color: /"fontSize":24,"color":"(#[0-9a-f]+)"/.exec(json)?.[1] };
};

test('not liked: outline white heart, formatted count, pressing toggles', async () => {
  const toggle = await setup(false);
  expect(icon().glyph).toBe(glyph('heart-outline'));
  expect(icon().color).toBe('#fff');
  expect(screen.getByText('1.2K')).toBeTruthy();
  const b = screen.getByLabelText(en.like);
  expect(b.props.accessibilityState.selected).toBe(false);
  await fireEvent.press(b);
  expect(toggle).toHaveBeenCalledWith(g);
});

test('liked: filled red heart, selected, label Unlike', async () => {
  await setup(true);
  expect(icon().glyph).toBe(glyph('heart'));
  expect(icon().color).toBe('#ff3b5c');
  expect(screen.getByLabelText(en.unlike).props.accessibilityState.selected).toBe(true);
});

test('Spanish labels and count format', async () => {
  await setup(false, 'es');
  expect(screen.getByLabelText(es.like)).toBeTruthy();
  expect(screen.getByText('1,2 K')).toBeTruthy();
});

test('onPress and filled replace the like action and the icon; the count and the label follow the like', async () => {
  const toggle = jest.fn();
  const onPress = jest.fn();
  const api: LikesApi = { isLiked: () => false, count: (x) => x.likes ?? 0, toggle };
  await render(
    <SettingsProvider initial={enSettings} store={memoryStore()}>
      <LikesContext.Provider value={api}><LikeButton game={g} filled onPress={onPress} /></LikesContext.Provider>
    </SettingsProvider>,
  );
  expect(icon().glyph).toBe(glyph('heart'));
  expect(screen.getByText('1.2K')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText(en.like));
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(toggle).not.toHaveBeenCalled();
});

test('a heart filled by Interested but not liked still says Like and is not selected', async () => {
  await setup(false, 'en', true);
  expect(icon().glyph).toBe(glyph('heart'));
  const b = screen.getByLabelText(en.like);
  expect(b.props.accessibilityState.selected).toBe(false);
  expect(screen.queryByLabelText(en.unlike)).toBeNull();
});

test('a liked game shown with an empty heart still says Unlike', async () => {
  await setup(true, 'en', false);
  expect(icon().glyph).toBe(glyph('heart-outline'));
  expect(screen.getByLabelText(en.unlike).props.accessibilityState.selected).toBe(true);
});
