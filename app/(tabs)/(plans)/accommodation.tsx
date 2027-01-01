import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, LayoutAnimation, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { PlaceMap } from '../../../components/activities/PlaceMap';
import { Dropdown } from '../../../components/Dropdown';
import { EmptyState } from '../../../components/EmptyState';
import { Flag } from '../../../components/Flag';
import { MissingRoute } from '../../../components/MissingRoute';
import { PillRow } from '../../../components/PillRow';
import { PosterCard } from '../../../components/PosterCard';
import { DetailCard, DetailNotes, DetailRow, DetailSeparator, LinkCard, SectionControl, SectionHead, SlotCard, StatusChip } from '../../../components/SheetRows';
import { StayPicture, StayPoster } from '../../../components/StayPoster';
import { StaysMap } from '../../../components/StaysMap';
import { mapsUrl, nightsText, placeLine } from '../../../components/stayText';
import { Colors } from '../../../constants/colors';
import { Typography, FontSize } from '../../../constants/typography';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useJourneyAccommodations } from '../../../hooks/useAccommodations';
import { useLinkPictures } from '../../../hooks/useLinkPictures';
import { defaultStay, formatMoney, primaryOption, staysMatchStop, updatePlan, type AccommodationOption, type AccommodationPlan } from '../../../lib/accommodationModel';
import { changeAccommodation } from '../../../lib/accommodations';
import { askGeocoder, isJustTheCity } from '../../../lib/activityPlaces';
import { amountText } from '../../../lib/amounts';
import { getJourneyWithLegs, type JourneyLeg, type JourneyWithLegs } from '../../../lib/database';
import { formatDayRange, toYmd } from '../../../lib/days';
import { errorText } from '../../../lib/i18n/errorText';
import { listingIdOf } from '../../../lib/stayFinder';
import { useHunt } from '../../../lib/stayFinderStore';
import { exactAddress, hasDetails, isBooked, openingStop, orderPlaces, unbook, withPictures, withSeen } from '../../../lib/stayPlan';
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

/**
 * Where to stay on a trip, built like the things to do: a pill per stop and
 * below it one of three things, never a mix. Nothing yet: the two ways to
 * find a place. Places saved: where they are and what they look like, each with
 * its price. Booked: the page is the bed itself, with what one needs at the door.
 *
 * Everything here is planning. Nothing on this page writes to the timeline;
 * a booked place becomes a stay only when the phone is there.
 */
export default function StaysScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const params = useLocalSearchParams<Params>();
  const journeyId = Number(params.journeyId);
  const readOnly = params.readOnly === '1';
  const [journey, setJourney] = useState<JourneyWithLegs | null | undefined>(undefined);
  const loadJourney = useCallback(() => {
    if (journeyId) getJourneyWithLegs(journeyId).then(setJourney);
  }, [journeyId]);
  useFocusEffect(loadJourney);
  const { plans, loaded, refresh } = useJourneyAccommodations(journeyId);

  const legs = useMemo(() => (journey?.legs ?? []).filter((l) => l.sync_id), [journey]);
  const [picked, setPicked] = useState<string | null>(params.stopSyncId ?? null);
  useEffect(() => { if (params.stopSyncId) setPicked(params.stopSyncId); }, [params.stopSyncId]);
  // Chosen once: a place booked here must not move the page on to the next stop.
  const ready = journey !== undefined && loaded;
  if (ready && legs.length && !legs.some((l) => l.sync_id === picked)) setPicked(openingStop(legs, plans, toYmd(new Date()))!.sync_id);
  const leg = legs.find((l) => l.sync_id === picked) ?? null;
  const plan = leg ? plans.get(leg.sync_id!) ?? null : null;

  if (!params.journeySyncId || !journeyId || journey === null) return <MissingRoute title={t('stays.title')} message={t('documents.tripGone')} />;
  if (!ready || !leg) return <Stack.Screen options={{ title: t('stays.title') }} />;

  const booked = !!plan && isBooked(plan);
  const empty = !booked && !plan?.options.length;
  // What the sheets and the search need to know of the stop.
  const stop = { stopSyncId: leg.sync_id!, journeySyncId: params.journeySyncId, city: leg.city, country: leg.country, countryCode: leg.country_code, start: leg.start_date, end: leg.end_date };
  const go = (screen: string, extra: Record<string, string> = {}) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: `/(tabs)/(plans)/${screen}`, params: { ...stop, ...extra, ...(readOnly && { readOnly: '1' }) } } as any);
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: t('stays.title'),
          headerRight: readOnly || booked || (empty && plan?.needed === false)
            ? undefined
            : () => <AddPlace stopSyncId={leg.sync_id!} go={go} />,
        }}
      />
      {/* One list for every state, as on the things to do: the pills stay where they were scrolled to. */}
      <ScrollView
        contentInsetAdjustmentBehavior={empty ? 'never' : 'automatic'}
        alwaysBounceVertical={!empty}
        contentContainerStyle={[styles.content, empty && styles.contentEmpty]}
      >
        {legs.length > 1 && (
          <View>
            <PillRow
              options={legs.map((l) => {
                const its = plans.get(l.sync_id!);
                return {
                  key: l.sync_id!,
                  label: l.city,
                  leading: <Flag code={l.country_code} size={18} />,
                  icon: its && isBooked(its) ? 'checkmark-circle' as const : undefined,
                  active: l === leg,
                  onPress: () => setPicked(l.sync_id!),
                };
              })}
            />
          </View>
        )}
        <StopStay key={leg.sync_id!} leg={leg} plan={plan} journeySyncId={params.journeySyncId} readOnly={readOnly} owner={journey.shared_owner_name ?? null} go={go} onChanged={refresh} />
      </ScrollView>
    </>
  );
}

/** Left and right of everything on the page. */
const MARGIN = 16;

type Go = (screen: string, extra?: Record<string, string>) => void;

/** The plus: the same two ways in as the empty page has, and as a menu like the one on the things to do. */
function AddPlace({ stopSyncId, go }: { stopSyncId: string; go: Go }) {
  const { t } = useTranslation();
  const seen = Object.keys(useHunt(stopSyncId)?.places ?? {}).length;
  return (
    <Dropdown
      right
      options={[
        { id: 'stay-search', label: t('stays.search'), subtitle: seen ? t('finder.seenBefore', { count: seen }) : undefined, icon: 'magnifyingglass' },
        { id: 'stay-option-edit', label: t('stays.addManually'), icon: 'square.and.pencil' },
      ]}
      onPick={(screen) => go(screen)}
    >
      <View hitSlop={12} accessibilityRole="button" accessibilityLabel={t('stays.add')}>
        <Ionicons name="add" size={26} color={Colors.text} />
      </View>
    </Dropdown>
  );
}

/** What there is for one stop. */
function StopStay({ leg, plan: filed, journeySyncId, readOnly, owner, go, onChanged }: { leg: JourneyLeg; plan: AccommodationPlan | null; journeySyncId: string; readOnly: boolean; owner: string | null; go: Go; onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const width = useWindowDimensions().width - 2 * MARGIN;
  const hunt = useHunt(leg.sync_id!);
  const stop = { sync_id: leg.sync_id!, start_date: leg.start_date, end_date: leg.end_date };

  // Filed before the search knew its picture: shown at once, and kept for the other devices and friends.
  const plan = filed && hunt && !readOnly ? withSeen(filed, hunt.places) : filed;
  const more = plan !== filed;
  useEffect(() => {
    if (!more || !hunt) return;
    changeAccommodation(journeySyncId, { sync_id: leg.sync_id!, start_date: leg.start_date, end_date: leg.end_date }, (p) => withSeen(p, hunt.places))
      .then(onChanged)
      .catch((error) => console.error('Failed to keep the pictures:', error));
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
    if (news === '[]') return;
    changeAccommodation(journeySyncId, { sync_id: leg.sync_id!, start_date: leg.start_date, end_date: leg.end_date }, (p) => withPictures(p, JSON.parse(news)))
      .then(onChanged)
      .catch((error) => console.error('Failed to keep the pictures:', error));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [news]);

  const street = useStreets([plan?.booking?.address, ...(plan?.options ?? []).map((o) => exactAddress(null, o))], leg);
  const pointOf = (o: AccommodationOption): RoutePoint | null =>
    o.latitude !== null && o.longitude !== null ? { latitude: o.latitude, longitude: o.longitude } : street(exactAddress(null, o));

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
      {t('stays.stopRuns', { range: formatDayRange(leg.start_date, leg.end_date), nights: nightsText(stay.check_in, stay.check_out, t) })}
      {!readOnly && <Text style={styles.noteLink} onPress={() => change((p) => updatePlan(p, stay), t('stays.datesUpdated'))}>{` ${t('stays.matchDates')}`}</Text>}
    </Text>
  );

  const seen = Object.keys(hunt?.places ?? {}).length;
  if (!plan || (!isBooked(plan) && !plan.options.length)) {
    const notNeeded = plan?.needed === false;
    return (
      <View style={styles.emptyWrap}>
        {!notNeeded && dates && <View style={styles.emptyNote}>{dates}</View>}
        <EmptyState
          icons={[{ name: 'key', color: '#A6B4C2' }, { name: 'bed', color: '#4DC1FF' }, { name: 'search', color: '#A6B4C2' }]}
          title={notNeeded ? t('stays.noneNeededTitle') : t('stays.emptyTitle', { city: leg.city })}
          subtitle={
            notNeeded
              ? t('stays.noneNeededSub')
              : readOnly
                ? t('activities.friendNothing', { owner: owner ?? t('activities.yourFriend') })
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
  const open = (o: AccommodationOption) => {
    const point = pointOf(o);
    go('stay-option', { optionId: o.id, ...(point && { lat: String(point.latitude), lng: String(point.longitude) }) });
  };

  const notes = plan.notes ? (
    <View style={styles.list}>
      <SectionHead title={t('plans.notes')} />
      <DetailCard><Text selectable style={styles.notesText}>{plan.notes}</Text></DetailCard>
    </View>
  ) : null;

  if (booked) {
    const others = places.map((o) => <LinkCard key={o.id} icon="bed-outline" image={photoOf(o)} title={o.name} sub={placeLine(o, t) || o.address || undefined} onPress={() => open(o)} />);
    const address = exactAddress(plan.booking, place);
    return <Bed leg={leg} plan={plan} place={place} photo={place && photoOf(place)} address={address} point={street(address) ?? (place && pointOf(place))} width={width} others={others} dates={dates} notes={notes} readOnly={readOnly} go={go} change={change} />;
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
        line={`${formatDayRange(leg.start_date, leg.end_date)} · ${nightsText(stay.check_in, stay.check_out, t)}`}
        width={width}
        onPress={open}
      />
      {dates}
      <View style={styles.posters}>
        <SectionHead title={t('stays.saved', { count: places.length })} />
        {places.map((o) => (
          <StayPoster
            key={o.id}
            place={o}
            photo={photoOf(o)}
            city={leg.city}
            point={pointOf(o)}
            width={width}
            lead={
              plan.booking?.option_id === o.id
                ? <StatusChip label={t('stays.cancelled')} muted />
                : plan.selected_option_id === o.id ? <StatusChip label={t('stays.favourite')} icon="star" /> : undefined
            }
            onPress={() => open(o)}
          />
        ))}
      </View>
      {notes}
    </>
  );
}

// ─── Booked ──────────────────────────────────────────────────────────────────

/** Answers kept for the session: the geocoder is rate-limited and an address does not move. */
const streets = new Map<string, RoutePoint | null>();

/** Looks up the points of addresses; null while one is not known. The middle of the city means the street was not found. */
function useStreets(addresses: (string | null | undefined)[], leg: JourneyLeg): (address: string | null) => RoutePoint | null {
  const { city, country, country_code: code } = leg;
  const keyOf = (address: string) => `${address}|${city}`;
  const [, redraw] = useState(0);
  const missing = JSON.stringify(addresses.filter((a) => a && !streets.has(keyOf(a))));
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // One after the other: the geocoder turns a burst away.
      for (const address of JSON.parse(missing) as string[]) {
        try {
          const point = await askGeocoder(`${address}, ${city}, ${country}`);
          streets.set(`${address}|${city}`, point && !(await isJustTheCity(point, city, country, code)) ? point : null);
        } catch {
          // No connection: not remembered, the next look asks again.
        }
        if (cancelled) return;
      }
      if (missing !== '[]') redraw((n) => n + 1);
    })();
    return () => { cancelled = true; };
  }, [missing, city, country, code]);
  return (address) => (address ? streets.get(keyOf(address)) ?? null : null);
}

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
  const b = plan.booking;
  const where = address ?? place?.address ?? null;
  const edit = () => go('stay-option-edit', { booked: '1', ...(place && { optionId: place.id }) });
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
        {arriving && <SlotCard icon="key-outline" title={t('stays.arrive')} sub={t('stays.arriveSub')} onPress={edit} />}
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
          <TouchableOpacity onPress={edit} activeOpacity={0.5}>
            <Text style={styles.actionText}>{t('common.edit')}</Text>
          </TouchableOpacity>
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
  actionText: { ...Typography.bodyMedium, fontWeight: '600' },
  deleteText: { ...Typography.bodyMedium, color: Colors.error },
});
