import { useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GameDetailsView } from '../../../src/components/GameDetailsView';
import { BackButton, HeaderButton } from '../../../src/components/HeaderButton';
import { useGoBack } from '../../../src/navigation/useGoBack';
import { useSaved } from '../../../src/saved/SavedProvider';
import { useFolderGames } from '../../../src/saved/useFolderGames';
import { useGameMenu } from '../../../src/saved/useGameMenu';
import { useCopy } from '../../../src/settings/SettingsProvider';
import { black, colors, white } from '../../../src/theme';

export { ErrorBoundary } from '../../../src/components/ScreenError';

/** Full-screen horizontal viewer over the games of a folder: swipe to move between them. */
export default function FolderViewer() {
  const { folder = 'all', appid } = useLocalSearchParams<{ folder: string; appid: string }>();
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const focused = useIsFocused();
  const { width } = useWindowDimensions();
  const { loaded } = useSaved();
  const games = useFolderGames(folder);
  const { openGameMenu, menuElement } = useGameMenu(folder);
  const listRef = useRef<FlatList>(null);
  // Dragging a timeline must not page to the next game.
  const [scrubbing, setScrubbing] = useState(false);

  // The visible game is remembered by appid, so a sync that adds or removes other games does not move us.
  const [currentId, setCurrentId] = useState<number | null>(null);
  // Index the list is scrolled to, and the last index the visible game had (for when it disappears).
  const scrolledTo = useRef(0);
  const lastIndex = useRef(0);

  const goBack = useGoBack(`/saved/${folder}`);

  let index = -1;
  if (loaded && games.length > 0) {
    index = currentId === null ? -1 : games.findIndex((g) => g.appid === currentId);
    // setState during render on purpose: the derived current game must be right in this very render, so the list
    // never paints (or mounts) with a stale index; React re-runs the component before committing.
    if (currentId === null) {
      // First render with data: the requested game, or the first one when it is not in the folder.
      const start = Math.max(0, games.findIndex((g) => g.appid === Number(appid)));
      index = start;
      scrolledTo.current = start;
      setCurrentId(games[start].appid);
    } else if (index < 0) {
      // The visible game left the folder: the one that took its place, or the last.
      index = Math.min(lastIndex.current, games.length - 1);
      setCurrentId(games[index].appid);
    }
  }

  useEffect(() => {
    if (loaded && games.length === 0) goBack();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, games.length]);

  // Before paint, so a list that shifted under the visible game is realigned without flashing a neighbour.
  useLayoutEffect(() => {
    if (index < 0) return;
    lastIndex.current = index;
    if (index !== scrolledTo.current) {
      scrolledTo.current = index;
      listRef.current?.scrollToIndex({ index, animated: false });
    }
  }, [index, games]);

  const onSettle = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const page = Math.min(Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width)), games.length - 1);
    scrolledTo.current = page;
    if (games[page]) setCurrentId(games[page].appid);
  };

  const current = index >= 0 ? games[index] : undefined;
  return (
    <View style={styles.screen}>
      {current && (
        <FlatList
          ref={listRef}
          data={games}
          horizontal
          pagingEnabled
          scrollEnabled={!scrubbing}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(g) => String(g.appid)}
          testID="viewer-list"
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          initialScrollIndex={index}
          initialNumToRender={2}
          windowSize={3}
          maxToRenderPerBatch={1}
          onMomentumScrollEnd={onSettle}
          renderItem={({ item }) => (
            <View style={{ width, flex: 1 }}>
              <GameDetailsView
                appid={item.appid}
                active={item.appid === current.appid}
                focused={focused}
                onScrubbingChange={item.appid === current.appid ? setScrubbing : undefined}
              />
            </View>
          )}
        />
      )}
      <View style={[styles.header, { top: insets.top + 8 }]} pointerEvents="box-none">
        <BackButton onMedia onPress={goBack} />
        <View style={styles.titles} pointerEvents="none">
          <Text style={styles.name} numberOfLines={1}>{current?.name ?? ''}</Text>
          {current && <Text style={styles.position}>{copy.pagerPosition(index + 1, games.length)}</Text>}
        </View>
        {current && <HeaderButton onMedia icon="ellipsis-horizontal" label={copy.gameMenu} onPress={() => openGameMenu(current)} />}
      </View>
      {menuElement}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  header: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  titles: { flex: 1, alignItems: 'center' },
  name: { color: colors.white, fontSize: 15, fontWeight: '700', textShadowColor: black(0.8), textShadowRadius: 4 },
  position: { color: white(0.8), fontSize: 12, textShadowColor: black(0.8), textShadowRadius: 4 },
});
