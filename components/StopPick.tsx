import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Dropdown } from './Dropdown';
import { Flag } from './Flag';
import { Colors } from '../constants/colors';
import { Typography, FontSize } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import type { JourneyLeg } from '../lib/database';
import { formatDayRange } from '../lib/days';

const NO_STOP = '__none__';

/**
 * The stop a thing to do or an expense belongs to, at the right of its row:
 * flag, city and days, and a menu with the trip's stops. Without `onPick` it
 * only says which one it is.
 */
export function StopPick({
  legs,
  stopId,
  title,
  onPick,
  textStyle,
}: {
  legs: JourneyLeg[];
  stopId: string | null;
  /** Over the menu's choices. */
  title?: string;
  onPick?: (stopId: string | null) => void;
  textStyle?: StyleProp<TextStyle>;
}) {
  const { t } = useTranslation();
  const stop = legs.find((l) => !!l.sync_id && l.sync_id === stopId) ?? null;
  const value = stop ? `${stop.city}, ${formatDayRange(stop.start_date, stop.end_date)}` : t('expenses.noStop');
  const shown = (
    <View
      style={styles.pick}
      accessible={!!onPick}
      accessibilityRole={onPick ? 'button' : undefined}
      accessibilityLabel={onPick ? `${t('expenses.stop')}, ${value}` : undefined}
    >
      {stop && <Flag code={stop.country_code} size={14} />}
      <Text style={[styles.text, textStyle]} numberOfLines={1}>{value}</Text>
      {onPick && <Ionicons name="chevron-expand" size={14} color={Colors.textTertiary} />}
    </View>
  );
  if (!onPick) return shown;
  return (
    <Dropdown
      right
      title={title}
      value={stop?.sync_id ?? NO_STOP}
      options={[
        ...legs.filter((l) => l.sync_id).map((l) => ({ id: l.sync_id!, label: l.city, subtitle: formatDayRange(l.start_date, l.end_date) })),
        { id: NO_STOP, label: t('expenses.noStop') },
      ]}
      onPick={(id) => onPick(id === NO_STOP ? null : id)}
      style={styles.menu}
    >
      {shown}
    </Dropdown>
  );
}

const styles = StyleSheet.create({
  menu: { flexShrink: 1, alignSelf: 'center' },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  text: { ...Typography.bodySmall, fontSize: FontSize.subheadline, fontWeight: '500', flexShrink: 1 },
});
