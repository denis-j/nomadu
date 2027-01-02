import { useCallback, useMemo, useState } from 'react';
import { Alert } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { deleteJourneyLeg, getJourneyWithLegs, parseDate, type JourneyLeg } from '../../../../lib/database';
import { Flag } from '../../../../components/Flag';
import { bedText, nightsText } from '../../../../components/stayText';
import { SectionLabel } from '../../../../components/visaForm';
import { SheetMap, SheetPage } from '../../../../components/SheetPage';
import { StatRow, StatTile } from '../../../../components/StatTile';
import { CityTips } from '../../../../components/MarkdownTips';
import { MissingRoute } from '../../../../components/MissingRoute';
import { ACTIVITIES_ICON } from '../../../../components/activities/visuals';
import { transportInfo } from '../../../../components/TransportPicker';
import { getRuleForCitizen, type VisaRule } from '../../../../constants/visaRules';
import { useAccommodation } from '../../../../hooks/useAccommodations';
import { useVisaTracker } from '../../../../hooks/useVisaTracker';
import { countDays, formatLongDay, toYmd } from '../../../../lib/days';
import { setPendingActivities, setPendingStay } from '../../../../lib/accommodationBridge';
import { useJourneyActivities } from '../../../../hooks/useActivities';
import { DetailCard, DetailNotes, DetailRow, DetailSeparator, LinkCard } from '../../../../components/SheetRows';
import { ACTIVITIES_UI } from '../../../../lib/activityModel';
import { primaryOption } from '../../../../lib/accommodationModel';
import { isBooked } from '../../../../lib/stayPlan';
import { useTrip } from '../../../../hooks/useTrip';
import { reportError } from '../../../../lib/monitoring';
import { showToast } from '../../../../lib/toast';
import { errorText } from '../../../../lib/i18n/errorText';
import { useTranslation } from '../../../../contexts/LanguageContext';
import { activeLanguage } from '../../../../lib/i18n/locale';

type TFunc = (key: string, params?: Record<string, string | number>) => string;

type Params = {
  legId: string;
  journeyId: string;
  country: string;
  countryCode: string;
  city: string;
  start: string;
  end: string;
  transport: string;
  latitude?: string;
  longitude?: string;
  notes?: string;
  /** '1' when the start is fixed by the previous stop and only the length is chosen. */
  lockStart?: string;
  /** Sync ids: what the accommodation plan is keyed by. */
  stopSyncId?: string;
  journeySyncId?: string;
  /** '1' on a friend's trip: look, do not touch. */
  readOnly?: string;
  /** The visa line of the itinerary's card, and its colour when it warns. */
  visa?: string;
  /** What it is counted against, the row's label: "Visa-free". */
  visaKind?: string;
  visaColor?: string;
};


/** Where the stop stands from today: "Starts in 50 days", "Today: Day 2 of 4", "Ended 3 days ago". */
function whenStat(start: Date, end: Date, days: number, t: TFunc): { label: string; value: string; unit?: string } {
  const today = parseDate(toYmd(new Date()));
  if (today < start) {
    const until = countDays(today, start) - 1;
    return until === 1 ? { label: t('stopInfo.starts'), value: t('stopInfo.tomorrow') } : { label: t('stopInfo.starts'), value: t('stopInfo.inDays', { count: until }), unit: t('stopInfo.days') };
  }
  if (today > end) {
    const ago = countDays(end, today) - 1;
    return ago === 1 ? { label: t('stopInfo.ended'), value: t('stopInfo.yesterday') } : { label: t('stopInfo.ended'), value: `${ago}`, unit: t('stopInfo.daysAgo') };
  }
  return { label: t('stopInfo.today'), value: t('stopInfo.dayN', { n: countDays(start, today) }), unit: t('stopInfo.ofDays', { days }) };
}

/** The visa rule in a sentence, or what it means when there is none to track. */
function visaLabel(rule: VisaRule | null, t: TFunc): string | null {
  if (!rule) return null;
  if (rule.ruleType === 'visa_required') return t('stopInfo.visaRequired');
  // English keeps the rule's own label; other languages rebuild it from the
  // numbers, since the label is English data ("60 days visa-free").
  if (activeLanguage() === 'en') return rule.label;
  if (rule.ruleType === 'rolling_window') return t('stopInfo.visaWindow', { n: rule.allowedDays, window: rule.windowDays });
  if (rule.ruleType === 'visa_on_arrival') return rule.allowedDays > 0 ? t('stopInfo.visaOnArrivalDays', { n: rule.allowedDays }) : t('stopInfo.visaOnArrival');
  return rule.allowedDays > 0 ? t('stopInfo.visaFreeDays', { n: rule.allowedDays }) : t('stopInfo.visaFree');
}

// ─── Screen ──────────────────────────────────────────────────────────────────

export default function StopInfoScreen() {
  const { t, countryName } = useTranslation();
  const router = useRouter();
  const nav = useNavigation();
  const params = useLocalSearchParams<Params>();
  const { city, country, countryCode } = params;
  const complete = !!params.start && !!params.end && !!city;

  // What the itinerary handed over, until the stop has been changed from here.
  const [leg, setLeg] = useState<JourneyLeg | null>(null);
  useFocusEffect(useCallback(() => {
    if (!params.journeyId || !params.legId) return;
    getJourneyWithLegs(Number(params.journeyId))
      .then((journey) => setLeg(journey?.legs.find((l) => l.id === Number(params.legId)) ?? null))
      .catch((err) => reportError(err, 'stop:read'));
  }, [params.journeyId, params.legId]));
  const start = leg?.start_date ?? params.start;
  const end = leg?.end_date ?? params.end;
  const notes = leg ? leg.notes : params.notes;

  const startDate = parseDate(start ?? toYmd(new Date()));
  const endDate = parseDate(end ?? toYmd(new Date()));
  const days = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / 86_400_000) + 1);
  const transport = transportInfo(leg?.transport ?? params.transport);

  const { plan: stay } = useAccommodation(params.stopSyncId);
  const stopIds = useMemo(() => [params.stopSyncId ?? null], [params.stopSyncId]);
  const { byStop: activitiesByStop } = useJourneyActivities(params.journeySyncId, stopIds);
  const things = params.stopSyncId ? activitiesByStop.get(params.stopSyncId) ?? [] : [];
  const { readOnly } = useTrip(params.journeySyncId, params.readOnly);
  const bed = stay && isBooked(stay) ? stay : null;
  const saved = stay ? bedText(stay, t) : null;

  // What the itinerary's card says: only the whole trip knows how many days
  // are left here. Without an answer, or once the dates are others, the rule
  // for this passport.
  const { citizenshipCode } = useVisaTracker();
  const when = whenStat(startDate, endDate, days, t);
  const counted = start === params.start && end === params.end;
  const visa = (counted ? params.visa : null) ?? visaLabel(citizenshipCode ? getRuleForCitizen(citizenshipCode, countryCode) : null, t);

  const handleEdit = () => {
    router.push({
      pathname: '/(tabs)/(plans)/stop-info/edit',
      params: {
        legId: params.legId,
        journeyId: params.journeyId,
        country,
        city,
        start,
        end,
        transport: transport.type,
        ...(notes && { notes }),
        ...(params.lockStart && { lockStart: params.lockStart }),
      },
    });
  };

  const openAccommodation = () => {
    if (!params.stopSyncId || !params.journeySyncId) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // Not a replace: the journey screen pushes the page once this sheet is
    // gone (see accommodationBridge for why).
    setPendingStay({ stopSyncId: params.stopSyncId, journeySyncId: params.journeySyncId, readOnly });
    nav.goBack();
  };

  const openActivities = () => {
    if (!params.stopSyncId || !params.journeySyncId) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPendingActivities({ stopSyncId: params.stopSyncId, journeySyncId: params.journeySyncId, readOnly });
    nav.goBack();
  };

  const handleDelete = () => {
    Alert.alert(t('stopInfo.deleteStopTitle'), t('stopInfo.removeFromJourney', { city: city ?? '' }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteJourneyLeg(Number(params.legId));
          } catch (err) {
            showToast(errorText(err, t('expenses.couldNotDelete')), 'error');
            return;
          }
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          nav.goBack();
          showToast(t('stopInfo.stopRemoved'));
        },
      },
    ]);
  };

  if (!complete) return <MissingRoute title={t('stopInfo.stop')} message={t('plans.stopGone')} />;

  const latitude = params.latitude ? Number(params.latitude) : null;
  const longitude = params.longitude ? Number(params.longitude) : null;
  const hasCoords = latitude !== null && longitude !== null && Number.isFinite(latitude) && Number.isFinite(longitude);

  return (
    <SheetPage
      kind={t('stopInfo.stop')}
      hero={hasCoords && <SheetMap latitude={latitude} longitude={longitude} />}
      plate={<Flag code={countryCode} size={28} />}
      title={city}
      sub={countryName(country)}
      onEdit={readOnly ? undefined : handleEdit}
      onDelete={readOnly ? undefined : handleDelete}
      deleteLabel={t('stopInfo.deleteStop')}
    >
      {/* Stats: each fact once; the dates themselves are in the card below */}
      <StatRow>
        <StatTile label={t('stopInfo.duration')} value={`${days}`} unit={days === 1 ? t('stopInfo.day') : t('stopInfo.durationDays')} />
        <StatTile label={when.label} value={when.value} unit={when.unit} />
        <StatTile label={t('plans.transport')} value={t(`transport.${transport.type}`)} icon={transport.icon} />
      </StatRow>

      {/* Details */}
      <SectionLabel>{t('stopInfo.stopDetails')}</SectionLabel>
      <DetailCard>
        <DetailRow icon="log-in-outline" label={t('stopInfo.arrival')} value={formatLongDay(startDate)} />
        <DetailSeparator />
        <DetailRow icon="log-out-outline" label={t('stopInfo.departure')} value={formatLongDay(endDate)} />
        {visa ? (
          <>
            <DetailSeparator />
            <DetailRow icon="document-text-outline" label={(counted ? params.visaKind : null) ?? t('stopInfo.visa')} value={visa} color={counted ? params.visaColor : undefined} />
          </>
        ) : null}
        {notes ? (
          <>
            <DetailSeparator />
            <DetailNotes text={notes} />
          </>
        ) : null}
      </DetailCard>

      {/* Where to stay. On a friend's trip only once they have a place. */}
      {params.stopSyncId && params.journeySyncId && (!readOnly || saved) ? (
        <LinkCard
          icon="bed-outline"
          title={(bed && primaryOption(bed)?.name) ?? t('stopInfo.whereToStay')}
          sub={bed ? t('stays.bookedNights', { nights: nightsText(bed.check_in, bed.check_out, t) }) : saved ?? t('stopInfo.searchOrAdd')}
          onPress={openAccommodation}
        />
      ) : null}

      {/* Things to do, the same way in. */}
      {ACTIVITIES_UI && params.stopSyncId && params.journeySyncId && (!readOnly || things.length > 0) ? (
        <LinkCard
          icon={ACTIVITIES_ICON}
          title={things.length === 0 ? t('nav.thingsToDo') : things.length === 1 ? t('stopInfo.oneThing') : t('stopInfo.manyThings', { count: things.length })}
          sub={things.length === 0 ? t('stopInfo.ideasSuggestions') : things.slice(0, 3).map((a) => a.title).join(', ')}
          onPress={openActivities}
        />
      ) : null}

      {/* Tips */}
      <SectionLabel>{t('stopInfo.tipsFor', { city: city ?? '' })}</SectionLabel>
      <DetailCard>
        <CityTips city={city} country={country} />
      </DetailCard>
    </SheetPage>
  );
}
