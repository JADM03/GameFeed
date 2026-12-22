import { Platform, StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { useCopy } from '../settings/SettingsProvider';

interface Props {
  name: string;
  onToggle(): void;
  /** Left out when the trailer cannot play. */
  onSpeed?(): void;
  onFullscreen?(): void;
}

/**
 * The trailer as a screen reader sees it: one button that pauses and plays, with the options of the hold menu as
 * actions. It takes no touches, so the gestures of the trailer below work as always. The view that holds the trailer
 * and its buttons must not be accessible: iOS would read it as one piece and never reach the buttons.
 */
export function TrailerAccess({ name, onToggle, onSpeed, onFullscreen }: Props) {
  const copy = useCopy();
  const actions = [
    // iOS activates through onAccessibilityTap, and would list this one as an extra action.
    ...(Platform.OS === 'android' ? [{ name: 'activate' }] : []),
    ...(onSpeed ? [{ name: 'speed', label: copy.speed }] : []),
    ...(onFullscreen ? [{ name: 'fullscreen', label: copy.fullScreen }] : []),
  ];
  const onAction = (e: AccessibilityActionEvent) => {
    switch (e.nativeEvent.actionName) {
      case 'activate': onToggle(); break;
      case 'speed': onSpeed?.(); break;
      case 'fullscreen': onFullscreen?.(); break;
    }
  };
  return (
    <View
      style={styles.layer}
      accessible
      accessibilityRole="button"
      accessibilityLabel={copy.trailerOf(name)}
      accessibilityActions={actions}
      onAccessibilityAction={onAction}
      onAccessibilityTap={onToggle}
    />
  );
}

const styles = StyleSheet.create({ layer: { ...StyleSheet.absoluteFill, pointerEvents: 'none' } });
