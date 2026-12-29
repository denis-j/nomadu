import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Screen, ScreenStack } from 'react-native-screens';

/**
 * Scrolling right after changing the tab or the page.
 *
 * On iOS 26, react-native-screens 4.23 switches all touches off until a
 * transition has ended (about half a second), so a swipe started in that time
 * is lost. It only ever blocks one stack at a time and frees the last one as
 * soon as another asks for it. So this keeps a stack of its own, a point in
 * size and invisible, and puts a new screen into it whenever a transition
 * begins: the block moves there, and the page scrolls at once.
 *
 * The library dropped the block in 4.26, which comes with Expo SDK 56. Then this
 * file can go, and `transitionStart` in `lib/stackEvents.ts`.
 */
const needed = Platform.OS === 'ios' && parseInt(String(Platform.Version), 10) >= 26;

let release: (() => void) | null = null;

/** For the `transitionStart` of every stack (`lib/stackEvents.ts`). */
export const freeTouches = () => release?.();

export function TouchRelease() {
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    release = () => setTurn((n) => n + 1);
    return () => { release = null; };
  }, []);
  if (!needed) return null;
  return (
    <View style={styles.box} pointerEvents="none" accessibilityElementsHidden>
      <ScreenStack style={StyleSheet.absoluteFill}>
        <Screen key={turn} isNativeStack enabled activityState={2} stackAnimation="none" style={StyleSheet.absoluteFill} />
      </ScreenStack>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
