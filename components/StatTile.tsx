import { Children } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { Dropdown, type DropdownOption } from './Dropdown';

const hasGlass = isLiquidGlassAvailable();
const Shell = hasGlass ? GlassView : View;
const glassProps = hasGlass ? { glassEffectStyle: 'regular' as const } : {};

/** "250.000 VND": the currency stays beside its amount, a little smaller if need be. From a million on there is no room for both. */
function isMoney(value: string, unit?: string): boolean {
  return !!unit && /^[A-Z]{3}$/.test(unit) && /^[\d.,]{1,8}$/.test(value);
}

/**
 * Two short words take two lines. On iOS the text shrinks as far as it has
 * to (React Native ignores `minimumFontScale` there), so one line made
 * "Auf der Suche" tiny. A long word stays on one, or it would break inside.
 */
function linesFor(value: string, unit?: string): number {
  if (isMoney(value, unit)) return 1;
  const words = [value, unit].filter(Boolean).join(' ').split(/\s+/);
  return words.length > 1 && words.every((w) => w.length <= 9) ? 2 : 1;
}

/**
 * One fact in a small glass tile: a grey label, a bold value, an optional
 * unit in grey after it. Three of them in a row sit under the title of the
 * stop and trip sheets and the stay page. `onPress` makes the tile a
 * control and adds a small chevron to say so; `options` makes it a menu
 * (a status to change) with the same chevron, the system's own pull-down
 * anchored to the tile.
 */
export function StatTile({
  label,
  value,
  unit,
  icon,
  onPress,
  options,
  menuValue,
  menuTitle,
  onPick,
}: {
  label: string;
  value: string;
  unit?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress?: () => void;
  /** The choices of the menu the tile opens; with these it needs no `onPress`. */
  options?: DropdownOption[];
  menuValue?: string | null;
  menuTitle?: string;
  onPick?: (id: string) => void;
}) {
  const control = !!onPress || !!options;
  const body = (
    <Shell {...glassProps} style={[styles.tile, !hasGlass && styles.tileFallback]}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.valueRow}>
        {icon && <Ionicons name={icon} size={16} color={Colors.text} />}
        <Text style={styles.value} numberOfLines={linesFor(value, unit)} adjustsFontSizeToFit minimumFontScale={isMoney(value, unit) ? 0.6 : 0.8}>
          {value}
          {unit && <Text style={styles.unit}> {unit}</Text>}
        </Text>
        {control && <Ionicons name="chevron-down" size={12} color={Colors.textTertiary} />}
      </View>
    </Shell>
  );
  if (options && onPick) {
    return (
      <Dropdown right title={menuTitle} options={options} value={menuValue} onPick={onPick} style={styles.menu}>
        {body}
      </Dropdown>
    );
  }
  if (!onPress) return body;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.pressable, pressed && { opacity: 0.7 }]}>
      {body}
    </Pressable>
  );
}

/**
 * The row three tiles share. Each tile sits in its own equal cell: the
 * system menu's native view took less than its share when it was a flex
 * child of the row itself, so the row no longer asks it to be one.
 */
export function StatRow({ children, style }: { children: React.ReactNode; style?: object }) {
  return (
    <View style={[styles.row, style]}>
      {Children.map(children, (child) => (child ? <View style={styles.cell}>{child}</View> : null))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  cell: { flex: 1, minWidth: 0 },
  // flexGrow, not flex: the cell takes its height from what is inside it, and
  // flex: 1 would ask for a height of zero and clip the tile to its padding.
  pressable: { flexGrow: 1 },
  menu: { flexGrow: 1, alignSelf: 'stretch' },
  tile: { flexGrow: 1, borderRadius: 14, padding: 14, gap: 4, overflow: 'hidden' },
  tileFallback: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  label: { ...Typography.tileLabel, marginBottom: 2 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  value: { ...Typography.cardValue, flexShrink: 1 },
  unit: { ...Typography.label, color: Colors.textSecondary },
});
