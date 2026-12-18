import { act, fireEvent, screen } from '@testing-library/react-native';
import { SaveButton } from '../src/components/SaveButton';
import { TrailerItem } from '../src/components/TrailerItem';
import { en as copy } from '../src/i18n/strings';
import type { ViewTracker } from '../src/feed/viewTracker';
import { game, renderWithSettings as render } from './helpers';
import { catalog, prices } from './fixtures';

const g = game({ appid: 7, name: 'Saveable' });

test('tapping saves and shows "Saved · Choose folder"', async () => {
  await render(<SaveButton game={g} />);
  await fireEvent.press(screen.getByLabelText(copy.save));
  expect(screen.getByLabelText(copy.saved)).toBeTruthy();
  expect(screen.getByText(copy.savedToast)).toBeTruthy();
  expect(screen.getByText(copy.chooseFolder)).toBeTruthy();
});

test('tapping a saved game removes it and Undo restores it', async () => {
  await render(<SaveButton game={g} />);
  await fireEvent.press(screen.getByLabelText(copy.save));
  await fireEvent.press(screen.getByLabelText(copy.saved));
  expect(screen.getByLabelText(copy.save)).toBeTruthy();
  expect(screen.getByText(copy.removedFromSaved)).toBeTruthy();
  await fireEvent.press(screen.getByText(copy.undo));
  expect(screen.getByLabelText(copy.saved)).toBeTruthy();
});

test('"Choose folder" opens the folder sheet for the game', async () => {
  await render(<SaveButton game={g} />);
  await fireEvent.press(screen.getByLabelText(copy.save));
  await fireEvent.press(screen.getByText(copy.chooseFolder));
  expect(screen.getByText(copy.done)).toBeTruthy();
});

describe('inside a trailer', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test("two quick taps on Save never reach the trailer's double tap", async () => {
    const tracker = {
      start: jest.fn(), progress: jest.fn(), ended: jest.fn(), errored: jest.fn(),
      pause: jest.fn(), resume: jest.fn(), finish: jest.fn(), currentAppid: catalog[0].appid as number | null,
    };
    const onTogglePause = jest.fn();
    await render(
      <TrailerItem
        game={catalog[0]} prices={prices} height={800} mounted={false} active={false} muted paused={false} userPaused={false}
        onToggleMute={jest.fn()} onTogglePause={onTogglePause} onInfo={jest.fn()}
        tracker={tracker as unknown as ViewTracker} platform="native"
      />,
    );
    await fireEvent.press(screen.getByLabelText(copy.save));
    await fireEvent.press(screen.getByLabelText(copy.saved));
    await act(async () => { jest.advanceTimersByTime(500); });
    expect(screen.queryByTestId('heart-burst')).toBeNull();
    expect(onTogglePause).not.toHaveBeenCalled();
  });
});
