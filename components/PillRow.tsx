import { useEffect, useRef, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';

const hasGlass = isLiquidGlassAvailable();

export interface PillOption {
  key: string;
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  /** Drawn where the icon would be, for a pill that leads with a face. */
  leading?: ReactNode;
  active?: boolean;
  /** For VoiceOver, where an icon on the pill says more than its label. */
  accessibilityLabel?: string;
  onPress: () => void;
  /** Secondary actions on the pill (rename, remove). Fires on active pills too. */
  onLongPress?: () => void;
}

/**
 * Horizontal row of pills, the app's filter control (years on the stats
 * screens, travellers in the document wallet). On iOS 26+ each pill is a
 * Liquid Glass capsule, white, black when active; older devices get flat surface
 * pills. Tapping an already active pill is a no-op, so callers can treat
 * onPress as "became active".
 *
 * The row runs to both edges of the screen, past the padding of the page or
 * sheet around it (`bleed`, 16 everywhere so far), so a pill leaves at the
 * edge and is not cut in the middle of the page. The active pill is always
 * in sight: at once when the row opens, gliding when it changes, whether by
 * a tap or from outside (a kind guessed from the title).
 */
export function PillRow({ options, tabular = false, bleed = 16 }: { options: PillOption[]; tabular?: boolean; bleed?: number }) {
  const scroll = useRef<ScrollView>(null);
  const width = useRef(0);
  const offset = useRef(0);
  const pills = useRef(new Map<string, { x: number; width: number }>());
  // What the row stands at: undefined until it has been laid out, null while no pill is active.
  const shown = useRef<string | null | undefined>(undefined);
  const activeKey = options.find((o) => o.active)?.key ?? null;
  const inset = bleed + 4;
  // The row and its pills are measured in any order.
  const reveal = () => {
    if (!width.current || shown.current === activeKey) return;
    const pill = activeKey === null ? undefined : pills.current.get(activeKey);
    if (activeKey !== null && !pill) return;
    const animated = shown.current !== undefined;
    shown.current = activeKey;
    if (!pill) return;
    // Some of the neighbour stays visible, so the row still says it goes on.
    const room = inset + 24;
    const left = pill.x + inset;
    if (left - room < offset.current) scroll.current?.scrollTo({ x: Math.max(0, left - room), animated });
    else if (left + pill.width + room > offset.current + width.current) scroll.current?.scrollTo({ x: left + pill.width + room - width.current, animated });
  };
  useEffect(reveal);
  const measured = (key: string) => (e: LayoutChangeEvent) => {
    const { x, width: w } = e.nativeEvent.layout;
    pills.current.set(key, { x, width: w });
    reveal();
  };

  const press = (opt: PillOption) => {
    if (opt.active) return;
    Haptics.selectionAsync();
    opt.onPress();
  };

  const spoken = (opt: PillOption) => ({
    accessibilityRole: 'button' as const,
    accessibilityState: { selected: !!opt.active },
    accessibilityLabel: opt.accessibilityLabel,
  });

  const content = (opt: PillOption) => (
    <>
      {opt.leading}
      {opt.icon && (
        <Ionicons name={opt.icon} size={15} color={opt.active ? Colors.white : Colors.text} />
      )}
      <Text
        style={[
          styles.pillText,
          tabular && styles.pillTextTabular,
          opt.active && styles.pillTextActive,
        ]}
      >
        {opt.label}
      </Text>
    </>
  );

  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      // A row of pills often stands over a field that is being typed in.
      keyboardShouldPersistTaps="handled"
      style={{ marginHorizontal: -bleed }}
      contentContainerStyle={[styles.row, { paddingHorizontal: inset }]}
      onLayout={(e) => { width.current = e.nativeEvent.layout.width; reveal(); }}
      onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.x; }}
      scrollEventThrottle={32}
    >
      {hasGlass ? (
        <View style={styles.glassContainer}>
          {options.map((opt) => (
            <GlassView
              key={opt.key}
              onLayout={measured(opt.key)}
              glassEffectStyle="regular"
              tintColor={opt.active ? Colors.text : Colors.surface}
              isInteractive
              style={styles.pillGlass}
            >
              <Pressable {...spoken(opt)} onPress={() => press(opt)} onLongPress={opt.onLongPress} style={[styles.pillInner, !!opt.leading && styles.pillWithFace]}>
                {content(opt)}
              </Pressable>
            </GlassView>
          ))}
        </View>
      ) : (
        <View style={styles.fallbackRow}>
          {options.map((opt) => (
            <Pressable
              key={opt.key}
              {...spoken(opt)}
              onLayout={measured(opt.key)}
              onPress={() => press(opt)}
              onLongPress={opt.onLongPress}
              style={({ pressed }) => [
                styles.pillFallback,
                !!opt.leading && styles.pillWithFace,
                opt.active && styles.pillFallbackActive,
                pressed && !opt.active && styles.pillPressed,
              ]}
            >
              {content(opt)}
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: {
    paddingVertical: 2,
  },
  glassContainer: {
    flexDirection: 'row',
    gap: 10,
  },
  pillGlass: {
    borderRadius: 999,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  pillInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  // A face is taller than the text it sits next to; keep the capsule from
  // growing around it.
  pillWithFace: { paddingLeft: 6, paddingVertical: 5 },
  fallbackRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pillFallback: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderCurve: 'continuous',
    backgroundColor: Colors.surfaceSecondary,
  },
  pillFallbackActive: {
    backgroundColor: Colors.text,
  },
  pillPressed: {
    opacity: 0.6,
  },
  pillText: {
    ...Typography.label,
    fontWeight: '600',
  },
  pillTextTabular: {
    fontVariant: ['tabular-nums'],
  },
  pillTextActive: {
    color: Colors.white,
  },
});
