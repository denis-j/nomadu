import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, LayoutAnimation, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { PlaceMap } from '../../../components/activities/PlaceMap';
import { Dropdown } from '../../../components/Dropdown';
import { EmptyState } from '../../../components/EmptyState';
import { Flag } from '../../../components/Flag';
import { HeaderAction } from '../../../components/HeaderAction';
import { MissingRoute } from '../../../components/MissingRoute';
import { PillRow } from '../../../components/PillRow';
import { PosterCard } from '../../../components/PosterCard';
import { DetailCard, DetailNotes, DetailRow, DetailSeparator, LinkCard, SectionControl, SectionHead, SlotCard, StatusChip } from '../../../components/SheetRows';
import { BookedPoster, StayPicture, StayPoster } from '../../../components/StayPoster';
import { StaysMap, TripStaysMap } from '../../../components/StaysMap';
import { mapsUrl, nightsText, placeLine } from '../../../components/stayText';
import type { BubbleIcon } from '../../../components/TimelineBubbles';
import { Colors } from '../../../constants/colors';
import { Typography, FontSize } from '../../../constants/typography';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useJourneyAccommodations } from '../../../hooks/useAccommodations';
import { useLinkPictures } from '../../../hooks/useLinkPictures';
import { useTrip } from '../../../hooks/useTrip';
import { defaultStay, formatMoney, primaryOption, staysMatchStop, updatePlan, type AccommodationOption, type AccommodationPlan } from '../../../lib/accommodationModel';
import { changeAccommodation } from '../../../lib/accommodations';
import { askGeocoder, isJustTheCity } from '../../../lib/activityPlaces';
import { amountText } from '../../../lib/amounts';
import type { JourneyLeg } from '../../../lib/database';
import { formatDayRange, toYmd } from '../../../lib/days';
import { errorText } from '../../../lib/i18n/errorText';
import { listingIdOf } from '../../../lib/stayFinder';
import { useHunt } from '../../../lib/stayFinderStore';
import { exactAddress, hasDetails, isBooked, openingStop, orderPlaces, shownPlaces, stopToFill, tripStays, unbook, withPictures, withSeen, type StopStay } from '../../../lib/stayPlan';
import { showToast } from '../../../lib/toast';
import type { RoutePoint } from '../../../lib/tripPhase';

type Params = {
  /** The journey's local id, for its stops. */
  journeyId: string;
  journeySyncId: string;
  /** Opened for one stop: its pill is on when the page comes up. */
  stopSyncId?: string;
  /** '1' on a friend's trip: their plan, shown as it is. */
  readOnly?: string;
};

/** The first pill, in place of a stop's sync id. */
const ALL = 'all';

/**
 * Where to stay on a trip, built like the things to do. "All" comes first and
 * says for every stop what there is. A stop's own pill shows one of three
 * things, never a mix. Nothing yet: the two ways to find a place. Places saved:
 * where they are and what they look like, each with its price. Booked: the page
 * is the bed itself, with what one needs at the door.
 *
 * Everything here is planning. Nothing on this page writes to the timeline;
 * a booked place becomes a stay only when the phone is there.
 */
export default function StaysScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<Params>();
  const journeyId = Number(params.journeyId);
  const { journey, readOnly } = useTrip(journeyId, params.readOnly);
  const { plans, loaded, refresh } = useJourneyAccommodations(journeyId);

  const legs = useMemo(() => (journey?.legs ?? []).filter((l) => l.sync_id), [journey]);
  const today = toYmd(new Date());
  const stays = useMemo(() => tripStays(legs, plans, today), [legs, plans, today]);
  // With a single stop to look at, "All" would say the same twice.
  const overview = stays.length > 1;
  const [picked, setPicked] = useState<string | null>(params.stopSyncId ?? null);
  useEffect(() => { if (params.stopSyncId) setPicked(params.stopSyncId); }, [params.stopSyncId]);
  // Chosen once: a place booked here must not move the page on to the next stop.
  // Without "All" it opens on the one stop that has something, also when that is over.
  const ready = journey !== undefined && loaded;
  if (ready && legs.length && !(picked === ALL ? overview : legs.some((l) => l.sync_id === picked))) {
    setPicked(overview ? ALL : (stays[0]?.stop ?? openingStop(legs, plans, today)!).sync_id);
  }
  const all = picked === ALL;
  /** The stop on the page; under "All" the one a new place most likely is for. */
  const leg = all ? stopToFill(legs, plans, today) : legs.find((l) => l.sync_id === picked) ?? null;
  const plan = leg ? plans.get(leg.sync_id!) ?? null : null;

  const scroll = useRef<ScrollView>(null);
  /** From a card further down to the page of its stop, which starts at the top. */
  const openStop = (id: string) => {
    scroll.current?.scrollTo({ y: 0, animated: false });
    setPicked(id);
  };

  if (!params.journeySyncId || !journeyId || journey === null) return <MissingRoute title={t('stays.title')} message={t('documents.tripGone')} />;
  if (!ready || !leg) return <Stack.Screen options={{ title: t('stays.title') }} />;

  const empty = all ? stays.every((s) => s.kind === 'open') : !(plan && isBooked(plan)) && !plan?.options.length;
  // What the sheets and the search need to know of the stop.
  const goFrom = (from: JourneyLeg): Go => (screen, extra) => {
    const stop = { stopSyncId: from.sync_id!, journeySyncId: params.journeySyncId, city: from.city, country: from.country, countryCode: from.country_code, start: from.start_date, end: from.end_date };
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: `/(tabs)/(plans)/${screen}`, params: { ...stop, ...extra, ...(readOnly && { readOnly: '1' }) } } as any);
  };
  const go = goFrom(leg);
  /** Seen from the whole trip the form also asks which stop it is for. */
  const addByHand = () => go('stay-option-edit', all ? { journeyId: String(journeyId) } : {});
  const owner = journey.shared_owner_name ?? null;
  const bed = !all && plan && isBooked(plan) ? plan : null;

  return (
    <>
      <Stack.Screen
        options={{
          title: t('stays.title'),
          headerRight: readOnly
            ? undefined
            : () => (
              <View style={styles.headerActions}>
                {bed && <HeaderAction edit onPress={() => editBooking(go, bed)} label={t('common.edit')} />}
                <AddPlace stopSyncId={leg.sync_id!} city={all ? leg.city : null} onSearch={() => go('stay-search')} onManual={addByHand} />
              </View>
            ),
        }}
      />
      {/* One list for every state, as on the things to do: the pills stay where they were scrolled to. */}
      <ScrollView
        ref={scroll}
        contentInsetAdjustmentBehavior={empty ? 'never' : 'automatic'}
        alwaysBounceVertical={!empty}
        contentContainerStyle={[styles.content, empty && styles.contentEmpty]}
      >
        {legs.length > 1 && (
          <View>
            <PillRow
              options={[
                ...(overview ? [{ key: ALL, label: t('documents.all'), active: all, onPress: () => setPicked(ALL) }] : []),
                ...legs.map((l) => {
                  const its = plans.get(l.sync_id!);
                  return {
                    key: l.sync_id!,
                    label: l.city,
                    leading: <Flag code={l.country_code} size={18} />,
                    ...(its && isBooked(its) && { icon: 'checkmark-circle' as const, accessibilityLabel: `${l.city}, ${t('stays.booked')}` }),
                    active: !all && l === leg,
                    onPress: () => setPicked(l.sync_id!),
                  };
                }),
              ]}
            />
          </View>
        )}
        {!all ? (
          <StopPage key={leg.sync_id!} leg={leg} plan={plan} journeySyncId={params.journeySyncId} readOnly={readOnly} owner={owner} go={go} onChanged={refresh} />
        ) : empty ? (
          <View style={styles.emptyWrap}>
            <NothingYet leg={leg} readOnly={readOnly} owner={owner} onSearch={() => go('stay-search')} onManual={addByHand} />
          </View>
        ) : (
          <TripPage
            title={journey.title}
            // On a friend's trip nothing can be done about a missing bed.
            stays={readOnly ? stays.filter((s) => s.kind !== 'open') : stays}
            journeySyncId={params.journeySyncId}
            readOnly={readOnly}
            goFrom={goFrom}
            onStop={openStop}
            onChanged={refresh}
          />
        )}
      </ScrollView>
    </>
  );
}

/** Left and right of everything on the page. */
const MARGIN = 16;

type Go = (screen: string, extra?: Record<string, string>) => void;

/** The form for a booked place and its booking in one. */
function editBooking(go: Go, plan: AccommodationPlan) {
  const place = primaryOption(plan);
  go('stay-option-edit', { booked: '1', ...(place && { optionId: place.id }) });
}

/** How many places the search has come across for a stop. */
const useSeenCount = (stopSyncId: string) => Object.keys(useHunt(stopSyncId)?.places ?? {}).length;

/** The plus: the same two ways in as the empty page has, and as a menu like the one on the things to do. */
function AddPlace({ stopSyncId, city, onSearch, onManual }: {
  stopSyncId: string;
  /** Said where the page itself does not tell which stop is searched for. */
  city: string | null;
  onSearch: () => void;
  onManual: () => void;
}) {
  const { t } = useTranslation();
  const seen = useSeenCount(stopSyncId);
  return (
    <Dropdown
      right
      options={[
        { id: 'search', label: t('stays.search'), subtitle: [city, seen ? t('finder.seenBefore', { count: seen }) : null].filter(Boolean).join(' · ') || undefined, icon: 'magnifyingglass' },
        { id: 'manual', label: t('stays.addManually'), icon: 'square.and.pencil' },
      ]}
      onPick={(id) => (id === 'search' ? onSearch() : onManual())}
    >
      <View hitSlop={12} accessibilityRole="button" accessibilityLabel={t('stays.add')}>
        <Ionicons name="add" size={26} color={Colors.text} />
      </View>
    </Dropdown>
  );
}

const EMPTY_ICONS: [BubbleIcon, BubbleIcon, BubbleIcon] = [{ name: 'key', color: '#A6B4C2' }, { name: 'bed', color: '#4DC1FF' }, { name: 'search', color: '#A6B4C2' }];

/** A trip without a single place: the two ways in, for the stop that comes first. */
function NothingYet({ leg, readOnly, owner, onSearch, onManual }: { leg: JourneyLeg; readOnly: boolean; owner: string | null; onSearch: () => void; onManual: () => void }) {
  const { t } = useTranslation();
  const seen = useSeenCount(leg.sync_id!);
  return (
    <EmptyState
      icons={EMPTY_ICONS}
      title={t('stays.nothingYet')}
      subtitle={readOnly ? t('stays.friendNothing', { owner: owner ?? t('activities.yourFriend') }) : t('stays.nothingYetSub', { city: leg.city })}
      primary={readOnly ? undefined : { label: t(seen ? 'stays.searchAgain' : 'stays.search'), icon: 'search', onPress: onSearch }}
      secondary={readOnly ? undefined : { label: t('stays.addManually'), icon: 'add-circle-outline', onPress: onManual }}
    />
  );
}

/**
 * A stop's plan as filed, filled up with the pictures and points that the
 * search or a link's own page has brought since: shown at once, and kept for
 * the other devices and friends.
 */
function useFilledPlan(leg: JourneyLeg, filed: AccommodationPlan | null, journeySyncId: string, readOnly: boolean, onChanged: () => Promise<void>) {
  const hunt = useHunt(leg.sync_id!);
  const keep = (what: (p: AccommodationPlan) => AccommodationPlan) =>
    changeAccommodation(journeySyncId, { sync_id: leg.sync_id!, start_date: leg.start_date, end_date: leg.end_date }, what)
      .then(onChanged)
      .catch((error) => console.error('Failed to keep the pictures:', error));

  const plan = filed && hunt && !readOnly ? withSeen(filed, hunt.places) : filed;
  const more = plan !== filed;
  useEffect(() => {
    if (more && hunt) keep((p) => withSeen(p, hunt.places));
    // Once per gap, not on every place the search takes in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [more]);

  // A place filed with a link only: the picture its page shows in a messenger, too.
  const photoOf = useLinkPictures(plan?.options ?? [], !readOnly);
  const found = (plan?.options ?? []).flatMap((o) => {
    const image = o.image_url ? null : photoOf(o);
    return image ? [{ id: o.id, url: o.url, image }] : [];
  });
  const news = JSON.stringify(found);
  useEffect(() => {
    if (news !== '[]') keep((p) => withPictures(p, JSON.parse(news)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [news]);

  return { plan, photoOf, seen: Object.keys(hunt?.places ?? {}).length };
}

/** The saved places, a card each. */
function SavedPosters({ places, plan, city, width, photoOf, pointOf, onOpen }: {
  places: AccommodationOption[];
  plan: AccommodationPlan;
  city: string;
  width: number;
  photoOf: (place: AccommodationOption) => string | null | undefined;
  pointOf: (place: AccommodationOption) => RoutePoint | null;
  onOpen: (place: AccommodationOption) => void;
}) {
  const { t } = useTranslation();
  return places.map((o) => (
    <StayPoster
      key={o.id}
      place={o}
      photo={photoOf(o)}
      city={city}
      point={pointOf(o)}
      width={width}
      chip={
        plan.booking?.option_id === o.id
          ? { label: t('stays.cancelled'), muted: true }
          : plan.selected_option_id === o.id ? { label: t('stays.favourite'), icon: 'star' } : undefined
      }
      onPress={() => onOpen(o)}
    />
  ));
}

/** What the sheet of a place is told: which one, and where it is. */
const placeParams = (o: AccommodationOption, point: RoutePoint | null) => ({ optionId: o.id, ...(point && { lat: String(point.latitude), lng: String(point.longitude) }) });

// ─── All stops ───────────────────────────────────────────────────────────────

/** The whole trip: where its places are, then what there is for each stop. */
function TripPage({ title, stays, journeySyncId, readOnly, goFrom, onStop, onChanged }: {
  title: string;
  stays: StopStay<JourneyLeg>[];
  journeySyncId: string;
  readOnly: boolean;
  goFrom: (leg: JourneyLeg) => Go;
  onStop: (stopSyncId: string) => void;
  onChanged: () => Promise<void>;
}) {
  const shown = stays.flatMap(({ stop, plan }) => (plan ? [{ leg: stop, plan, places: shownPlaces(plan) }] : []));
  const points = usePoints(shown);
  const placed = shown.flatMap(({ leg, plan, places }) =>
    (isBooked(plan) ? [points.ofBed(leg, plan, places[0] ?? null)] : places.map((o) => points.ofPlace(leg, o))).filter((p) => p !== null));
  const stops = stays.flatMap(({ stop: { latitude, longitude } }) => (latitude !== null && longitude !== null ? [{ latitude, longitude }] : []));
  return (
    <>
      <TripStaysMap places={placed} stops={stops} name={title} />
      {stays.map((stay) => (
        <StopGroup key={stay.stop.sync_id!} stay={stay} points={points} journeySyncId={journeySyncId} readOnly={readOnly} go={goFrom(stay.stop)} onStop={() => onStop(stay.stop.sync_id!)} onChanged={onChanged} />
      ))}
    </>
  );
}

/** One stop among all: its bed, or what is saved for it, or that there is nothing yet. */
function StopGroup({ stay: { stop: leg, plan: filed, kind }, points, journeySyncId, readOnly, go, onStop, onChanged }: {
  stay: StopStay<JourneyLeg>;
  points: Points;
  journeySyncId: string;
  readOnly: boolean;
  go: Go;
  /** To the stop's own pill. */
  onStop: () => void;
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const width = useWindowDimensions().width - 2 * MARGIN;
  const { plan, photoOf, seen } = useFilledPlan(leg, filed, journeySyncId, readOnly, onChanged);
  const places = plan ? shownPlaces(plan) : [];
  // Saved next to a booked one: on the stop's page, and not gone without a word.
  const others = plan && kind === 'booked' ? plan.options.length - places.length : 0;
  const pointOf = (o: AccommodationOption) => points.ofPlace(leg, o);
  const bed = places[0] ?? null;
  return (
    <View style={styles.posters}>
      <SectionHead
        title={leg.city}
        leading={<Flag code={leg.country_code} size={18} />}
        meta={formatDayRange(leg.start_date, leg.end_date)}
        right={others > 0 ? <SectionControl label={t('stays.saved', { count: others })} onPress={() => { Haptics.selectionAsync(); onStop(); }} /> : undefined}
      />
      {!plan || kind === 'open' ? (
        <SlotCard icon="bed-outline" title={t('stays.nothingYet')} sub={seen ? t('stays.emptySeen', { count: seen }) : t('stopInfo.searchOrAdd')} onPress={onStop} />
      ) : kind === 'booked' ? (
        <BookedPoster
          name={bed?.name ?? null}
          photo={bed && photoOf(bed)}
          where={exactAddress(plan.booking, bed) ?? bed?.address ?? nightsText(plan.check_in, plan.check_out, t)}
          point={points.ofBed(leg, plan, bed)}
          width={width}
          onPress={() => { Haptics.selectionAsync(); onStop(); }}
        />
      ) : (
        <SavedPosters places={places} plan={plan} city={leg.city} width={width} photoOf={photoOf} pointOf={pointOf} onOpen={(o) => go('stay-option', placeParams(o, pointOf(o)))} />
      )}
    </View>
  );
}

// ─── One stop ────────────────────────────────────────────────────────────────

/** What there is for one stop. */
function StopPage({ leg, plan: filed, journeySyncId, readOnly, owner, go, onChanged }: { leg: JourneyLeg; plan: AccommodationPlan | null; journeySyncId: string; readOnly: boolean; owner: string | null; go: Go; onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const width = useWindowDimensions().width - 2 * MARGIN;
  const stop = { sync_id: leg.sync_id!, start_date: leg.start_date, end_date: leg.end_date };
  const { plan, photoOf, seen } = useFilledPlan(leg, filed, journeySyncId, readOnly, onChanged);
  const points = usePoints(plan ? [{ leg, plan, places: plan.options }] : []);
  const pointOf = (o: AccommodationOption) => points.ofPlace(leg, o);

  const change = async (what: (p: AccommodationPlan) => AccommodationPlan, toast?: string) => {
    try {
      await changeAccommodation(journeySyncId, stop, what);
      await onChanged();
      if (toast) showToast(toast);
    } catch (err) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
    }
  };

  const stay = defaultStay(stop);
  const dates = !plan || staysMatchStop(plan, stop) ? null : (
    <Text style={styles.note}>
      {t('stays.stopRuns', { range: formatDayRange(leg.start_date, leg.end_date) })}
      {!readOnly && <Text style={styles.noteLink} onPress={() => change((p) => updatePlan(p, stay), t('stays.datesUpdated'))}>{` ${t('stays.matchDates')}`}</Text>}
    </Text>
  );

  if (!plan || (!isBooked(plan) && !plan.options.length)) {
    const notNeeded = plan?.needed === false;
    return (
      <View style={styles.emptyWrap}>
        {!notNeeded && dates && <View style={styles.emptyNote}>{dates}</View>}
        <EmptyState
          icons={EMPTY_ICONS}
          title={notNeeded ? t('stays.noneNeededTitle') : t('stays.emptyTitle', { city: leg.city })}
          subtitle={
            notNeeded
              ? t('stays.noneNeededSub')
              : readOnly
                ? t('stays.friendNothing', { owner: owner ?? t('activities.yourFriend') })
                : seen ? t('stays.emptySeen', { count: seen }) : t('stays.emptySub')
          }
          primary={
            readOnly
              ? undefined
              : notNeeded
                ? { label: t('stays.lookAnyway'), icon: 'search', onPress: () => change((p) => updatePlan(p, { needed: true })) }
                : { label: t(seen ? 'stays.searchAgain' : 'stays.search'), icon: 'search', onPress: () => go('stay-search') }
          }
          secondary={readOnly || notNeeded ? undefined : { label: t('stays.addManually'), icon: 'add-circle-outline', onPress: () => go('stay-option-edit') }}
        />
      </View>
    );
  }

  const booked = isBooked(plan);
  const place = primaryOption(plan);
  const places = orderPlaces(plan.options.filter((o) => !booked || o.id !== place?.id), plan.selected_option_id);
  const open = (o: AccommodationOption) => go('stay-option', placeParams(o, pointOf(o)));

  const notes = plan.notes ? (
    <View style={styles.list}>
      <SectionHead title={t('plans.notes')} />
      <DetailCard><Text selectable style={styles.notesText}>{plan.notes}</Text></DetailCard>
    </View>
  ) : null;

  if (booked) {
    const others = places.map((o) => <LinkCard key={o.id} icon="bed-outline" image={photoOf(o)} title={o.name} sub={placeLine(o, t) || o.address || undefined} onPress={() => open(o)} />);
    const address = exactAddress(plan.booking, place);
    return <Bed leg={leg} plan={plan} place={place} photo={place && photoOf(place)} address={address} point={points.ofBed(leg, plan, place)} width={width} others={others} dates={dates} notes={notes} readOnly={readOnly} go={go} change={change} />;
  }

  const pins = places.flatMap((o) => {
    const point = pointOf(o);
    return point ? [{ place: o, point }] : [];
  });
  return (
    <>
      <StaysMap
        pins={pins}
        city={leg.latitude !== null && leg.longitude !== null ? { latitude: leg.latitude, longitude: leg.longitude } : null}
        countryCode={leg.country_code}
        name={leg.city}
        // From the day one comes to the day one leaves: the last day of the stop is a night short of that.
        line={`${formatDayRange(plan.check_in, plan.check_out)} · ${nightsText(plan.check_in, plan.check_out, t)}`}
        width={width}
        onPress={open}
      />
      {dates}
      <View style={styles.posters}>
        <SectionHead title={t('stays.saved', { count: places.length })} />
        <SavedPosters places={places} plan={plan} city={leg.city} width={width} photoOf={photoOf} pointOf={pointOf} onOpen={open} />
      </View>
      {notes}
    </>
  );
}

// ─── Where the places are ────────────────────────────────────────────────────

/** Answers kept for the session: the geocoder is rate-limited and an address does not move. */
const streets = new Map<string, RoutePoint | null>();
const streetKey = (address: string, leg: JourneyLeg) => `${address}|${leg.city}`;

interface Points {
  ofPlace: (leg: JourneyLeg, place: AccommodationOption) => RoutePoint | null;
  /** The address of the booking is the door, a place's own point may be the district. */
  ofBed: (leg: JourneyLeg, plan: AccommodationPlan, place: AccommodationOption | null) => RoutePoint | null;
}

/** The points of places, looked up by their address where they have none; null while one is not known. The middle of the city means the street was not found. */
function usePoints(stops: { leg: JourneyLeg; plan: AccommodationPlan; places: AccommodationOption[] }[]): Points {
  const [, redraw] = useState(0);
  const missing = JSON.stringify(stops.flatMap(({ leg, plan, places }) =>
    [plan.booking?.address, ...places.map((o) => (o.latitude === null || o.longitude === null ? exactAddress(null, o) : null))]
      .filter((address) => !!address && !streets.has(streetKey(address, leg)))
      .map((address) => ({ key: streetKey(address!, leg), address, city: leg.city, country: leg.country, code: leg.country_code }))));
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // One after the other: the geocoder turns a burst away.
      for (const { key, address, city, country, code } of JSON.parse(missing)) {
        try {
          const point = await askGeocoder(`${address}, ${city}, ${country}`);
          streets.set(key, point && !(await isJustTheCity(point, city, country, code)) ? point : null);
        } catch {
          // No connection: not remembered, the next look asks again.
        }
        if (cancelled) return;
      }
      if (missing !== '[]') redraw((n) => n + 1);
    })();
    return () => { cancelled = true; };
  }, [missing]);

  const street = (leg: JourneyLeg, address: string | null) => (address ? streets.get(streetKey(address, leg)) ?? null : null);
  const ofPlace: Points['ofPlace'] = (leg, o) =>
    o.latitude !== null && o.longitude !== null ? { latitude: o.latitude, longitude: o.longitude } : street(leg, exactAddress(null, o));
  return { ofPlace, ofBed: (leg, plan, place) => street(leg, exactAddress(plan.booking, place)) ?? (place && ofPlace(leg, place)) };
}

// ─── Booked ──────────────────────────────────────────────────────────────────

/** Too long for a column on the right. */
const long = (text: string) => text.length > 32 || text.includes('\n');

/** The bed of a stop: who to ring for and how to get in first, everything else after it. */
function Bed({ plan, place, photo, address, point, width, leg, others, dates, notes, readOnly, go, change }: {
  leg: JourneyLeg;
  plan: AccommodationPlan;
  place: AccommodationOption | null;
  /** Undefined while it is being looked for. */
  photo: string | null | undefined;
  /** One can stand in front of it; the point may be no more than the district. */
  address: string | null;
  point: RoutePoint | null;
  width: number;
  others: React.ReactNode[];
  dates: React.ReactNode;
  notes: React.ReactNode;
  readOnly: boolean;
  go: Go;
  change: (what: (p: AccommodationPlan) => AccommodationPlan, toast?: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [othersOpen, setOthersOpen] = useState(false);
  // One that was just added is there to be seen, not behind the fold.
  const [known, setKnown] = useState(others.length);
  if (known !== others.length) {
    setKnown(others.length);
    if (others.length > known) setOthersOpen(true);
  }
  const b = plan.booking;
  const where = address ?? place?.address ?? null;
  const arriving = !readOnly && (!b?.check_in_info || !address) && toYmd(new Date()) <= plan.check_out;

  const rows = ([
    ['log-in-outline', t('plans.checkIn'), b?.check_in_info, true],
    ['log-out-outline', t('plans.checkOut'), b?.check_out_info],
    ['receipt-outline', t('stays.bookingNumber'), b?.booking_reference],
    ['call-outline', t('plans.contact'), b?.provider_contact],
    ['calendar-outline', t('plans.dates'), `${formatDayRange(plan.check_in, plan.check_out)} · ${nightsText(plan.check_in, plan.check_out, t)}`],
    // An agent may file a place for other nights than the plan's.
    ['calendar-outline', t('stays.placeDates'), place && (place.check_in !== plan.check_in || place.check_out !== plan.check_out) ? `${formatDayRange(place.check_in, place.check_out)} · ${nightsText(place.check_in, place.check_out, t)}` : null],
    ['cash-outline', t('plans.paid'), b ? formatMoney(b.price, b.currency) : null],
    ['lock-closed-outline', t('stays.deposit'), b ? formatMoney(b.deposit, b.deposit_currency) : null],
    ['refresh-outline', t('stays.cancellation'), place?.cancellation_policy],
    ['create-outline', t('plans.notes'), [b?.notes, place?.notes].filter(Boolean).join('\n\n'), true],
    ['star-outline', t('plans.howWasIt'), [b?.review_rating == null ? null : `★ ${amountText(b.review_rating)}`, b?.review_text].filter(Boolean).join(' · ')],
  ] as [keyof typeof Ionicons.glyphMap, string, string | null | undefined, boolean?][]).filter((r) => !!r[2]);

  // An agent files the listing's link here now and then: that is no reservation.
  const reservation = b?.booking_url && !listingIdOf(b.booking_url) && b.booking_url !== place?.url ? b.booking_url : null;
  const listing = place?.url ?? b?.booking_url ?? null;

  const takeBack = () => {
    const run = () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      change(unbook);
    };
    if (!hasDetails(b)) return run();
    Alert.alert(t('stays.unbookTitle'), t('stays.unbookBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.remove'), style: 'destructive', onPress: run },
    ]);
  };

  return (
    <>
      {photo !== null || point ? (
        <PosterCard
          countries={[leg.country_code]}
          lead={<StatusChip label={t('stays.booked')} icon="checkmark" />}
          said={t('stays.booked')}
          title={place?.name ?? t('stays.bookedPlace')}
          titleLines={2}
          meta={where ?? leg.city}
          width={width}
          height={HERO}
        >
          <StayPicture photo={photo} point={point} />
        </PosterCard>
      ) : (
        <View style={styles.header}>
          <Text style={styles.title}>{place?.name ?? t('stays.bookedPlace')}</Text>
          <Text style={styles.subtitle}>{where ?? leg.city}</Text>
        </View>
      )}

      <View style={styles.list}>
        {arriving && <SlotCard icon="key-outline" title={t('stays.arrive')} sub={t('stays.arriveSub')} onPress={() => editBooking(go, plan)} />}
        <DetailCard>
          {rows.map(([icon, label, value, paragraph], i) => (
            <Fragment key={label}>
              {i > 0 && <DetailSeparator />}
              {paragraph || long(value!) ? <DetailNotes icon={icon} label={label} text={value!} /> : <DetailRow icon={icon} label={label} value={value!} />}
            </Fragment>
          ))}
        </DetailCard>
        {address && <LinkCard icon="navigate-outline" title={t('stays.directions')} sub={address} onPress={() => Linking.openURL(mapsUrl(address))} />}
        {reservation ? (
          <LinkCard icon="receipt-outline" title={t('stays.openReservation')} sub={bare(reservation)} onPress={() => Linking.openURL(reservation)} />
        ) : listing ? (
          <LinkCard icon="open-outline" title={place?.platform ? t('stays.openOn', { platform: place.platform }) : t('stays.openLink')} sub={bare(listing)} onPress={() => Linking.openURL(listing)} />
        ) : null}
      </View>

      {dates}

      {/* Without a photo the map is the picture on top already. */}
      {point && photo && (
        <View style={styles.map}>
          <PlaceMap latitude={point.latitude} longitude={point.longitude} delta={address ? undefined : DISTRICT} lift={0} style={StyleSheet.absoluteFill} />
        </View>
      )}

      {others.length > 0 && (
        <View style={styles.list}>
          <SectionHead
            title={t('stays.alsoSaved', { count: others.length })}
            right={(
              <SectionControl
                label={t(othersOpen ? 'stays.hide' : 'stays.show')}
                onPress={() => {
                  Haptics.selectionAsync();
                  LayoutAnimation.configureNext(LayoutAnimation.create(220, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
                  setOthersOpen((v) => !v);
                }}
              />
            )}
          />
          {othersOpen && others}
        </View>
      )}
      {notes}

      {!readOnly && (
        <View style={styles.actions}>
          <TouchableOpacity onPress={takeBack} activeOpacity={0.5}>
            <Text style={styles.deleteText}>{t('stays.unbook')}</Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );
}

const bare = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\?.*$/, '');

/** The span of the map while only the district is known. */
const DISTRICT = 0.03;
/** Same as the map over the saved places. */
const HERO = 240;

const styles = StyleSheet.create({
  // Same page measures as the things to do.
  content: { padding: MARGIN, paddingBottom: 100, gap: 20 },
  contentEmpty: { flexGrow: 1, paddingBottom: 0 },
  emptyWrap: { flexGrow: 1, marginHorizontal: -MARGIN },
  emptyNote: { marginHorizontal: MARGIN },
  list: { gap: 10 },
  // Booked, and neither a photo nor a point: the name alone, as on its sheet.
  header: { alignItems: 'center', paddingTop: 8, paddingHorizontal: 8, gap: 4 },
  title: { ...Typography.displayMedium, fontSize: FontSize.title1, fontWeight: '700', textAlign: 'center' },
  subtitle: { ...Typography.titleSmall, fontWeight: '400', color: Colors.textSecondary, textAlign: 'center' },
  // As far apart as the trips in the album.
  posters: { gap: 12 },
  map: { height: HERO, borderRadius: 20, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: Colors.surfaceSecondary },
  note: { ...Typography.bodySmall, color: Colors.textSecondary, marginHorizontal: 4, lineHeight: 18 },
  noteLink: { fontWeight: '600', color: Colors.text },
  notesText: { ...Typography.bodySmall, fontSize: FontSize.subheadline, lineHeight: 20 },
  actions: { flexDirection: 'row', justifyContent: 'center', gap: 32, paddingVertical: 14 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  deleteText: { ...Typography.bodyMedium, color: Colors.error },
});
