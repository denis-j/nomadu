import { StatRow, StatTile } from './StatTile';
import { useTranslation } from '../contexts/LanguageContext';
import type { JourneyLeg } from '../lib/database';
import { tileAmount, tripTotals, type Expense } from '../lib/expenseModel';
import { appLocale } from '../lib/i18n/locale';
import { routeKm, type RoutePoint } from '../lib/tripPhase';

/**
 * Three facts under the map of a trip that is over. Dates and days are not
 * among them: the title above the map says those.
 */
export function TripFacts({ legs, route, expenses }: { legs: JourneyLeg[]; route: RoutePoint[]; expenses: Expense[] }) {
  const { t } = useTranslation();
  const countries = new Set(legs.map((l) => l.country_code).filter(Boolean)).size;
  const sums = tripTotals(expenses);
  const km = routeKm(route);
  return (
    <StatRow>
      <StatTile label={t('album.stops')} value={String(legs.length)} />
      {km > 0 && <StatTile label={t('album.distance')} value={km.toLocaleString(appLocale())} unit="km" />}
      {sums.length > 0
        ? <StatTile label={t('album.cost')} {...tileAmount(sums[0].total, sums[0].currency)} />
        : <StatTile label={t('album.countries')} value={String(countries)} />}
    </StatRow>
  );
}
