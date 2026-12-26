import { StyleSheet, Text, View } from 'react-native';
import { CloudCard } from './CloudCard';
import { StatRow, StatTile } from './StatTile';
import { TripStamp } from './TripStamp';
import { Colors } from '../constants/colors';
import { Typography } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';
import type { JourneyLeg } from '../lib/database';
import { formatDayRange, formatDaySmart } from '../lib/days';
import { tileAmount, totals, type Expense } from '../lib/expenseModel';
import { inCountry } from '../lib/i18n/country';
import { appLocale } from '../lib/i18n/locale';
import { routeKm, type RoutePoint } from '../lib/tripPhase';

/**
 * What a trip was, on its page once it is over: the days, where, and three
 * facts. The countdown and the suggestions it replaces were for planning.
 */
export function TripReturnCard({
  legs,
  route,
  days,
  start,
  end,
  expenses,
}: {
  legs: JourneyLeg[];
  route: RoutePoint[];
  days: number;
  start: string;
  end: string;
  expenses: Expense[];
}) {
  const { t, language, countryName } = useTranslation();
  const countries = [...new Map(legs.filter((l) => l.country_code).map((l) => [l.country_code, l.country])).entries()];
  const names = countries.map(([, name]) => inCountry(name, language));
  // "in Vietnam und Thailand", but "auf Malta und in Italien".
  const place = names.length === 1
    ? names[0]
    : names.length === 2
      ? t('album.inTwo', { a: names[0], b: names[0].startsWith('in ') ? names[1].replace(/^in /, '') : names[1] })
      : t('album.inMany', { count: names.length });

  const joined = countries.map(([, name]) => countryName(name)).join(' · ');
  const stampPlace = countries.length > 2 || (countries.length === 2 && joined.length > 24) ? `${countries.length} ${t('album.countries')}` : joined;
  const sums = totals(expenses);
  const km = routeKm(route);

  return (
    <View style={styles.wrap}>
      <CloudCard>
        <View style={styles.row}>
          <View style={styles.text}>
            <Text style={styles.since}>{t('album.backSince', { date: formatDaySmart(end) })}</Text>
            <Text style={styles.days}>{days}</Text>
            <Text style={styles.place} numberOfLines={2}>{t(days === 1 ? 'album.dayInOne' : 'album.dayInMany', { place })}</Text>
          </View>
          <TripStamp place={stampPlace} dates={`${formatDayRange(start, end)} ${end.slice(0, 4)}`} />
        </View>
      </CloudCard>
      <StatRow>
        <StatTile label={t('album.stops')} value={String(legs.length)} />
        {km > 0 && <StatTile label={t('album.distance')} value={km.toLocaleString(appLocale())} unit="km" />}
        {sums.length > 0
          ? <StatTile label={t('album.cost')} {...tileAmount(sums[0].total, sums[0].currency)} />
          : <StatTile label={t('album.countries')} value={String(countries.length)} />}
      </StatRow>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10, marginBottom: 16 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  text: { flex: 1 },
  since: { ...Typography.labelStrong, color: Colors.cloudyButtonText },
  // Proportional digits: a tabular 1 stands indented from the lines around it.
  days: { ...Typography.heroNumber, fontVariant: [], color: Colors.cloudyButtonText },
  place: { ...Typography.bodyMedium, color: Colors.cloudyButtonText },
});
