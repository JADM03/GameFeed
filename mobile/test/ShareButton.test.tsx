import { Share } from 'react-native';
import { fireEvent, screen } from '@testing-library/react-native';
import { ShareButton } from '../src/components/ShareButton';
import { shareGame } from '../src/social/share';
import { es } from '../src/i18n/strings';
import { ShareSheetContext } from '../src/social/ShareSheetProvider';
import { SettingsProvider } from '../src/settings/SettingsProvider';
import { render } from '@testing-library/react-native';
import { enSettings, fakeShare, memoryStore } from './helpers';

let spy: jest.SpyInstance;
beforeEach(() => { spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined }); });
afterEach(() => spy.mockRestore());

const hades = { appid: 1145360, name: 'Hades' };

test('the button opens the share sheet for the game instead of the system sheet', async () => {
  const open = jest.fn();
  const game = { ...hades, headerImage: 'https://img.test/h.jpg', genres: ['Action'] };
  await render(
    <SettingsProvider initial={{ ...enSettings, language: 'es' }} store={memoryStore()}>
      <ShareSheetContext.Provider value={{ ...fakeShare, open }}><ShareButton game={game} /></ShareSheetContext.Provider>
    </SettingsProvider>,
  );
  await fireEvent.press(screen.getByLabelText(es.share));
  expect(open).toHaveBeenCalledWith(game);
  expect(spy).not.toHaveBeenCalled();
});

test('shares the Spanish text', async () => {
  await shareGame(hades, 'es');
  expect(spy).toHaveBeenCalledWith({ message: 'Mira Hades en Steam — https://store.steampowered.com/app/1145360/' });
});

test('English text', async () => {
  await shareGame(hades, 'en');
  expect(spy).toHaveBeenCalledWith({ message: 'Check out Hades on Steam — https://store.steampowered.com/app/1145360/' });
});

test('errors are ignored', async () => {
  spy.mockRejectedValue(new Error('x'));
  await expect(shareGame(hades, 'en')).resolves.toBeUndefined();
});
