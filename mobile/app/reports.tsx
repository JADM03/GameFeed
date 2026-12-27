import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionMenu, type MenuSpec } from '../src/components/ActionMenu';
import { ScreenHeader } from '../src/components/ScreenHeader';
import { useToast } from '../src/components/Toast';
import { useGoBack } from '../src/navigation/useGoBack';
import { useCopy, useSettings } from '../src/settings/SettingsProvider';
import { relativeTime } from '../src/social/comments';
import type { ReportGroup } from '../src/social/reports';
import { useReports } from '../src/social/ReportsProvider';
import { colors, white } from '../src/theme';

export { ErrorBoundary } from '../src/components/ScreenError';

/** Settings → Reports, for moderators: what people reported, uncovered, and what to do with it. */
export default function ReportsScreen() {
  const insets = useSafeAreaInsets();
  const copy = useCopy();
  const toast = useToast();
  const { settings } = useSettings();
  const { list, resolve } = useReports();
  const [groups, setGroups] = useState<ReportGroup[] | 'loading' | 'error'>('loading');
  const [busy, setBusy] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuSpec | null>(null);
  const goBack = useGoBack();

  const load = useCallback(() => {
    setGroups('loading');
    list().then(setGroups, () => setGroups('error'));
  }, [list]);
  useEffect(load, [load]);

  const settle = async (group: ReportGroup, erase: boolean) => {
    if (busy !== null) return;
    setBusy(group.key);
    try {
      await resolve(group, erase);
      setGroups((now) => (Array.isArray(now) ? now.filter((g) => g.key !== group.key) : now));
    } catch {
      toast.show(copy.reportResolveFailed);
    } finally {
      setBusy(null);
    }
  };
  const askErase = (group: ReportGroup) => setMenu({
    title: copy.deleteComment,
    message: copy.deleteCommentConfirm,
    actions: [{ label: copy.deleteComment, destructive: true, onPress: () => { void settle(group, true); } }],
  });

  const button = (label: string, onPress: () => void, destructive = false) => (
    <Pressable
      style={styles.button}
      onPress={onPress}
      disabled={busy !== null}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy !== null }}
    >
      <Text style={[styles.buttonText, destructive && styles.destructive]}>{label}</Text>
    </Pressable>
  );
  const renderItem = ({ item }: { item: ReportGroup }) => {
    const { target } = item;
    const comment = target.kind === 'comment';
    return (
      <View style={[styles.card, busy === item.key && styles.dim]}>
        <View style={styles.meta}>
          <Text style={styles.name}>{`@${target.username}`}</Text>
          <Text style={styles.soft}>{comment ? copy.reportKindComment : copy.reportKindMessage}</Text>
          <Text style={styles.soft}>{relativeTime(item.last, Date.now(), settings.language)}</Text>
        </View>
        <Text style={styles.text}>{target.text}</Text>
        <View style={styles.reasons}>
          {item.reasons.map(({ reason, count }) => (
            <Text key={reason} style={styles.reason}>
              {count > 1 ? `${copy.reportReasons[reason]} × ${count}` : copy.reportReasons[reason]}
            </Text>
          ))}
        </View>
        {/* To disable the account in Firebase: hold it to copy it. */}
        <Text style={styles.soft}>{copy.reportAuthorId}</Text>
        <Text style={styles.id} selectable>{target.author}</Text>
        <View style={styles.actions}>
          {comment && button(copy.reportErase, () => askErase(item), true)}
          {button(comment ? copy.reportKeep : copy.reportDismiss, () => { void settle(item, false); })}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ScreenHeader title={copy.reportsTitle} onBack={goBack} />
      {groups === 'loading' && <ActivityIndicator style={styles.state} color={colors.white} />}
      {groups === 'error' && (
        <View style={styles.state}>
          <Text style={styles.stateText}>{copy.reportsError}</Text>
          {button(copy.retry, load)}
        </View>
      )}
      {Array.isArray(groups) && (
        <FlatList
          data={groups}
          keyExtractor={(g) => g.key}
          renderItem={renderItem}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 16 }]}
          ListEmptyComponent={<Text style={[styles.stateText, styles.state]}>{copy.reportsEmpty}</Text>}
        />
      )}
      <ActionMenu menu={menu} onClose={() => setMenu(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.black },
  list: { paddingHorizontal: 16, gap: 12 },
  state: { paddingVertical: 32, alignItems: 'center', gap: 12 },
  stateText: { color: white(0.7), fontSize: 15, textAlign: 'center' },
  card: { gap: 8, padding: 14, borderRadius: 12, backgroundColor: colors.surface },
  dim: { opacity: 0.5 },
  meta: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  name: { color: colors.white, fontSize: 15, fontWeight: '700' },
  soft: { color: white(0.6), fontSize: 13 },
  text: { color: colors.white, fontSize: 16 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reason: {
    color: colors.white, fontSize: 13, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden',
    backgroundColor: white(0.14),
  },
  id: { color: white(0.8), fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  button: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 10, backgroundColor: white(0.14) },
  buttonText: { color: colors.white, fontSize: 15, fontWeight: '600' },
  destructive: { color: colors.danger },
});
