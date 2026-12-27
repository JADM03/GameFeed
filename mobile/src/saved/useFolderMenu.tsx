import type { ReactElement } from 'react';
import { useState } from 'react';
import { ActionMenu, type MenuSpec } from '../components/ActionMenu';
import { TextPrompt } from '../components/TextPrompt';
import { useCopy } from '../settings/SettingsProvider';
import { INTERESTED } from './saved';
import { useSaved } from './SavedProvider';

/**
 * The menu of a folder: own folders offer Rename / Delete (with confirmation), the system
 * "interested" folder offers Empty (with confirmation) and 'all' has none.
 * Returns the function that opens it and the element to render (its dialogs).
 */
export function useFolderMenu(): { open(folderId: string): void; element: ReactElement } {
  const copy = useCopy();
  const saved = useSaved();
  const [menu, setMenu] = useState<MenuSpec | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);

  const open = (id: string) => {
    if (id === 'all') return;
    const meta = saved.state.folders[id];
    const system = id === INTERESTED || !!meta?.system;
    if (!system && (!meta || meta.deleted)) return;
    const title = system ? copy.interestedFolder : meta!.name;
    const confirm = (message: string, label: string, action: () => void) =>
      setMenu({ title, message, actions: [{ label, destructive: true, onPress: action }] });
    if (system) {
      setMenu({
        title,
        actions: [{
          label: copy.emptyFolder,
          onPress: () => confirm(copy.confirmEmptyFolder, copy.emptyFolder, () => saved.emptyFolder(id)),
        }],
      });
    } else {
      setMenu({
        title,
        actions: [
          { label: copy.rename, onPress: () => setRenaming({ id, name: meta!.name }) },
          {
            label: copy.deleteFolder,
            destructive: true,
            onPress: () => confirm(copy.confirmDeleteFolder, copy.deleteFolder, () => saved.deleteFolder(id)),
          },
        ],
      });
    }
  };

  const element = (
    <>
      <ActionMenu menu={menu} onClose={() => setMenu(null)} />
      <TextPrompt
        visible={renaming !== null}
        title={copy.rename}
        initial={renaming?.name}
        onSubmit={(name) => { if (renaming && saved.renameFolder(renaming.id, name)) setRenaming(null); }}
        onCancel={() => setRenaming(null)}
      />
    </>
  );
  return { open, element };
}
