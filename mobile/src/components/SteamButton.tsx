import { useCopy } from '../settings/SettingsProvider';
import { openStorePage } from '../steam/storePage';
import { GameButton } from './GameButton';
import { WideButton } from './WideButton';

/** Opens the game's official Steam store page. `tile` is the square button of the details page; `wide` is the labelled one. */
export function SteamButton({ appid, variant = 'tile' }: { appid: number; variant?: 'tile' | 'wide' }) {
  const copy = useCopy();
  const open = () => openStorePage(appid);
  if (variant === 'wide') return <WideButton icon="logo-steam" label={copy.openInSteam} onPress={open} />;
  return <GameButton variant="tile" icon="logo-steam" size={24} label={copy.openInSteam} onPress={open} />;
}
