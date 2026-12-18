import type { CatalogGame } from '@shared/catalog';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { FolderSheet } from '../src/components/FolderSheet';
import { en as copy } from '../src/i18n/strings';
import { MAX_GAME_FOLDERS } from '../src/saved/saved';
import { useSaved, type SavedApi } from '../src/saved/SavedProvider';
import { game, renderWithSettings as render } from './helpers';
import { OverlayProbe, overlayOpen } from './OverlayProbe';

const g = game({ appid: 3, name: 'Sheet Game' });
let api!: SavedApi;
function Probe() { api = useSaved(); return null; }

async function setup(onClose = jest.fn()) {
  const ui = (target: CatalogGame | null) => <><Probe /><FolderSheet game={target} onClose={onClose} /></>;
  await render(ui(null));
  await act(async () => { api.createFolder('Zelda'); api.saveInterested(g); });
  await screen.rerender(ui(g));
  return { onClose };
}
const checked = (name: string) => screen.getByRole('checkbox', { name }).props.accessibilityState?.checked ?? screen.getByRole('checkbox', { name }).props['aria-checked'];

test("lists folders with interested first and marks the game's folders", async () => {
  await setup();
  const names = screen.getAllByRole('checkbox').map((n) => n.props.accessibilityLabel ?? n.props['aria-label']);
  expect(names).toEqual([copy.interestedFolder, 'Zelda']);
  expect(checked(copy.interestedFolder)).toBe(true);
  expect(checked('Zelda')).toBe(false);
});

test('creating "  Roguelikes " adds a trimmed folder and ticks it', async () => {
  await setup();
  await fireEvent.press(screen.getByText(`+ ${copy.newFolder}`));
  const input = screen.getByPlaceholderText(copy.folderName);
  await fireEvent.changeText(input, '  Roguelikes ');
  await fireEvent(input, 'submitEditing');
  expect(checked('Roguelikes')).toBe(true);
  await fireEvent.press(screen.getByText(copy.done));
  const saved = api.state.games['3'];
  const created = Object.values(api.state.folders).find((f) => f.name === 'Roguelikes')!;
  expect(saved.folders).toContain(created.id);
});

test('Done applies the selection with setFolders', async () => {
  const { onClose } = await setup();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Zelda' }));
  await fireEvent.press(screen.getByRole('checkbox', { name: copy.interestedFolder }));
  expect(api.state.games['3'].folders).toEqual(['interested']);
  await fireEvent.press(screen.getByText(copy.done));
  const zelda = Object.values(api.state.folders).find((f) => f.name === 'Zelda')!;
  expect(api.state.games['3'].folders).toEqual([zelda.id]);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('Done on a game that is not saved saves it in the selection', async () => {
  const other = game({ appid: 4, name: 'Other' });
  const onClose = jest.fn();
  await render(<><Probe /><FolderSheet game={other} onClose={onClose} /></>);
  await act(async () => { api.createFolder('Zelda'); });
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Zelda' }));
  await fireEvent.press(screen.getByText(copy.done));
  const zelda = Object.values(api.state.folders).find((f) => f.name === 'Zelda')!;
  expect(api.state.games['4'].folders).toEqual([zelda.id]);
});

test('dismissing the sheet (backdrop or back) applies the ticked folders', async () => {
  const { onClose } = await setup();
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Zelda' }));
  await fireEvent.press(screen.getByLabelText(copy.close));
  const zelda = Object.values(api.state.folders).find((f) => f.name === 'Zelda')!;
  expect(api.state.games['3'].folders).toEqual(['interested', zelda.id]);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('dismissing without ticking anything does not save an unsaved game', async () => {
  const onClose = jest.fn();
  await render(<><Probe /><FolderSheet game={game({ appid: 9 })} onClose={onClose} /></>);
  await fireEvent.press(screen.getByLabelText(copy.close));
  expect(api.state.games['9']).toBeUndefined();
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('the folder name input is limited to 40 characters', async () => {
  await setup();
  await fireEvent.press(screen.getByText(`+ ${copy.newFolder}`));
  expect(screen.getByPlaceholderText(copy.folderName).props.maxLength).toBe(40);
});

test('closing with the same selection does not write the game again', async () => {
  const { onClose } = await setup();
  const before = api.state.games['3'].updatedAt;
  await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
  await fireEvent.press(screen.getByText(copy.done));
  expect(api.state.games['3'].updatedAt).toBe(before);
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('a game cannot be ticked into more than MAX_GAME_FOLDERS folders', async () => {
  await setup();
  await act(async () => { for (let i = 0; i < MAX_GAME_FOLDERS + 2; i++) api.createFolder(`Extra ${i}`); });
  const boxes = () => screen.getAllByRole('checkbox');
  for (const box of boxes()) {
    if (box.props.accessibilityState?.checked !== true) await fireEvent.press(box);
  }
  expect(boxes().filter((b) => b.props.accessibilityState?.checked === true)).toHaveLength(MAX_GAME_FOLDERS);
  await fireEvent.press(screen.getByText(copy.done));
  expect(api.state.games['3'].folders).toHaveLength(MAX_GAME_FOLDERS);
});

test('an open sheet counts as an open overlay, and closing it releases it', async () => {
  const ui = (target: CatalogGame | null) => <><OverlayProbe /><Probe /><FolderSheet game={target} onClose={jest.fn()} /></>;
  await render(ui(null));
  expect(overlayOpen()).toBe(false);
  await screen.rerender(ui(g));
  expect(overlayOpen()).toBe(true);
  await screen.rerender(ui(null));
  expect(overlayOpen()).toBe(false);
});
