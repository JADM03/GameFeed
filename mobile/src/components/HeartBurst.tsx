import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { colors } from '../theme';

/** A red heart that grows and fades out each time `trigger` increases. Never takes touches. */
export function HeartBurst({ trigger }: { trigger: number }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (trigger === 0) return;
    progress.setValue(0);
    const anim = Animated.timing(progress, { toValue: 1, duration: 600, easing: Easing.out(Easing.quad), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [trigger, progress]);

  if (trigger === 0) return null;
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1.6] });
  const opacity = progress.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] });
  return (
    <Animated.View testID="heart-burst" style={[styles.burst, { opacity, transform: [{ scale }] }]}>
      <Ionicons name="heart" size={96} color={colors.heart} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  burst: {
    pointerEvents: 'none', position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center',
    justifyContent: 'center',
  },
});
