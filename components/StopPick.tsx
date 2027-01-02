import { StyleSheet, Text, View } from 'react-native';
import { Dropdown, MenuMark, type DropdownOption } from './Dropdown';
import { Flag } from './Flag';
import { PickRow } from './visaForm';
import { Typography, FontSize } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import type { JourneyLeg } from '../lib/database';
import { formatDayRange } from '../lib/days';

const NO_STOP = '__none__';

const stopOf = (legs: JourneyLeg[], id: string | null) => legs.find((l) => !!l.sync_id && l.sync_id === id) ?? null;
const named = (l: JourneyLeg) => `${l.city}, ${formatDayRange(l.start_date, l.end_date)}`;
const choices = (legs: JourneyLeg[], note?: (l: JourneyLeg) => string | null): DropdownOption[] => legs
  .filter((l) => l.sync_id)
  .map((l) => ({ id: l.sync_id!, label: l.city, subtitle: [formatDayRange(l.start_date, l.end_date), note?.(l)].filter(Boolean).join(' · ') }));

/** Which stop, in a form: a row of its Card with the trip's stops as a menu. */
export function StopRow({ legs, stopId, onPick, before, without = true, note, last }: {
  legs: JourneyLeg[];
  stopId: string | null;
  onPick: (stopId: string | null) => void;
  /** A choice ahead of the stops, picked by its own id. */
  before?: DropdownOption;
  /** Whether it may belong to none of them. */
  without?: boolean;
  /** Said beside a stop's days in the menu. */
  note?: (leg: JourneyLeg) => string | null;
  last?: boolean;
}) {
  const { t } = useTranslation();
  const stop = stopOf(legs, stopId);
  const ahead = before && stopId === before.id ? before : null;
  // Its days are in the menu; beside the label there is only room for them where the city alone does not tell.
  const twice = !!stop && legs.filter((l) => l.city === stop.city).length > 1;
  return (
    <PickRow
      label={t('expenses.stop')}
      value={ahead?.label ?? (stop ? (twice ? named(stop) : stop.city) : t('expenses.noStop'))}
      leading={stop && <Flag code={stop.country_code} size={18} />}
      options={[...(before ? [before] : []), ...choices(legs, note), ...(without ? [{ id: NO_STOP, label: t('expenses.noStop') }] : [])]}
      selected={stopId ?? NO_STOP}
      onPick={(id) => onPick(id === NO_STOP ? null : id)}
      last={last}
    />
  );
}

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
}: {
  legs: JourneyLeg[];
  stopId: string | null;
  /** Over the menu's choices. */
  title?: string;
  onPick?: (stopId: string | null) => void;
}) {
  const { t } = useTranslation();
  const stop = stopOf(legs, stopId);
  const value = stop ? named(stop) : t('expenses.noStop');
  const shown = (
    <View
      style={styles.pick}
      accessible={!!onPick}
      accessibilityRole={onPick ? 'button' : undefined}
      accessibilityLabel={onPick ? `${t('expenses.stop')}, ${value}` : undefined}
    >
      {stop && <Flag code={stop.country_code} size={14} />}
      <Text style={styles.text} numberOfLines={1}>{value}</Text>
      {onPick && <MenuMark />}
    </View>
  );
  if (!onPick) return shown;
  return (
    <Dropdown
      right
      title={title}
      value={stop?.sync_id ?? NO_STOP}
      options={[
        ...choices(legs),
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
