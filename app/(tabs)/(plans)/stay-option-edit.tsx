import { useEffect, useState, type ReactNode } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Flag } from '../../../components/Flag';
import { FormScrollView } from '../../../components/FormScrollView';
import { HeaderAction } from '../../../components/HeaderAction';
import { MissingRoute } from '../../../components/MissingRoute';
import { MoneyRow, TextArea, TextRow, amountText, parseAmount, parseLink } from '../../../components/accommodationForm';
import { Card, ChoiceRow, SectionLabel, SwitchRow, visaFormStyles } from '../../../components/visaForm';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useAccommodation, useJourneyAccommodations } from '../../../hooks/useAccommodations';
import { useChanged, useDiscardGuard } from '../../../hooks/useDiscardGuard';
import { nightsBetween, type AccommodationOption, type AccommodationPlan } from '../../../lib/accommodationModel';
import { changeAccommodation, newPlaceId } from '../../../lib/accommodations';
import { track } from '../../../lib/analytics';
import { currencyForCountry } from '../../../lib/currencies';
import { getJourneyWithLegs, type JourneyLeg } from '../../../lib/database';
import { formatDayRange } from '../../../lib/days';
import { errorText } from '../../../lib/i18n/errorText';
import { askToReplace } from '../../../components/stayText';
import { editBooking, editPlace, exactAddress, fileNewPlace, hasDetails, isBooked, totalPrice, touched, type BookingFields, type Money, type PlaceFields } from '../../../lib/stayPlan';
import { showToast } from '../../../lib/toast';

type Params = {
  stopSyncId: string;
  journeySyncId: string;
  start: string;
  end: string;
  countryCode: string;
  /** A place on the list: the same form, filled in. */
  optionId?: string;
  /** '1' for the booking of that place, or one that has none on the list. */
  booked?: string;
  /** The journey's local id, for a new place added from the whole trip: the form then asks which stop it is for. */
  journeyId?: string;
};

/**
 * The one form about a place to stay: a new one, a saved one, the booked one.
 * It asks for what a person has at hand and sends only what was touched, so
 * whatever else an agent filed (fees, deposit, contact) stays as it is.
 */
export default function PlaceFormSheet() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const { plan, loaded } = useAccommodation(params.stopSyncId);
  const place = params.optionId ? plan?.options.find((o) => o.id === params.optionId) ?? null : null;
  const title = params.booked === '1' ? t('plans.editBooking') : params.optionId ? t('plans.editPlace') : t('stays.add');

  if (!params.stopSyncId || !params.journeySyncId || !params.start || !params.end) return <MissingRoute title={t('plans.place')} message={t('plans.stayGone')} />;
  if (!loaded) return <Stack.Screen options={{ title }} />;
  if ((params.optionId && !place) || (params.booked === '1' && !plan)) return <MissingRoute title={t('plans.place')} message={t('plans.placeGone')} />;
  if (params.journeyId && !place && params.booked !== '1') return <NewPlaceOfTrip title={title} params={params} />;
  // Not keyed by the plan's version: a sync arriving while typing emptied the form.
  return params.booked === '1'
    ? <BookingForm key="booking" title={title} plan={plan!} place={place} params={params} />
    : <PlaceForm key={place?.id ?? 'new'} title={title} plan={plan} place={place} params={params} />;
}

const text = (value: string) => value.trim() || null;
const money = (amount: string, currency: string): Money => {
  const n = parseAmount(amount, currency);
  return { amount: n, currency: n === null ? null : currency || null };
};

/** What both forms do when the checkmark is tapped. */
function useSave(params: Params) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  const save = async (change: (plan: AccommodationPlan) => AccommodationPlan, done: () => void) => {
    if (saving) return;
    setSaving(true);
    try {
      await changeAccommodation(params.journeySyncId, { sync_id: params.stopSyncId, start_date: params.start, end_date: params.end }, change);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      done();
    } catch (err) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      setSaving(false);
    }
  };
  return { saving, save };
}

/** A new place seen from the whole trip: the stop the page suggests is picked, every other one is a tap away. */
function NewPlaceOfTrip({ title, params }: { title: string; params: Params }) {
  const { t } = useTranslation();
  const journeyId = Number(params.journeyId);
  const { plans, loaded } = useJourneyAccommodations(journeyId);
  const [legs, setLegs] = useState<JourneyLeg[] | null>(null);
  const [stopId, setStopId] = useState(params.stopSyncId);
  useEffect(() => {
    getJourneyWithLegs(journeyId)
      .then((journey) => setLegs((journey?.legs ?? []).filter((l) => l.sync_id)))
      // Without the others it is still the form for the one stop.
      .catch(() => setLegs([]));
  }, [journeyId]);

  if (!legs || !loaded) return <Stack.Screen options={{ title }} />;
  const leg = legs.find((l) => l.sync_id === stopId);
  const chosen = leg ? { ...params, stopSyncId: stopId, start: leg.start_date, end: leg.end_date, countryCode: leg.country_code } : params;
  return (
    <PlaceForm title={title} plan={plans.get(chosen.stopSyncId) ?? null} place={null} params={chosen}>
      {leg && legs.length > 1 && (
        <>
          <SectionLabel>{t('activities.stop')}</SectionLabel>
          <Card>
            {legs.map((l, i) => {
              const plan = plans.get(l.sync_id!);
              return (
                <ChoiceRow
                  key={l.sync_id}
                  leading={<Flag code={l.country_code} size={18} />}
                  title={l.city}
                  subtitle={[formatDayRange(l.start_date, l.end_date), plan && isBooked(plan) ? t('stays.booked') : null].filter(Boolean).join(' · ')}
                  selected={l.sync_id === stopId}
                  onPress={() => setStopId(l.sync_id!)}
                  last={i === legs.length - 1}
                />
              );
            })}
          </Card>
        </>
      )}
    </PlaceForm>
  );
}

/** `children` is what only a new place is asked, after what it is and costs. */
function PlaceForm({ title, plan, place, params, children }: { title: string; plan: AccommodationPlan | null; place: AccommodationOption | null; params: Params; children?: ReactNode }) {
  const { t } = useTranslation();
  const { saving, save } = useSave(params);
  const known = place && totalPrice(place, nightsBetween(place.check_in, place.check_out));
  const suggested = place?.currency ?? plan?.requirements.currency ?? currencyForCountry(params.countryCode) ?? 'EUR';

  const [name, setName] = useState(place?.name ?? '');
  const [url, setUrl] = useState(place?.url ?? '');
  const [address, setAddress] = useState(place?.address ?? '');
  const [total, setTotal] = useState(amountText(known?.amount ?? null));
  const [currency, setCurrency] = useState(place?.currency ?? '');
  // Another stop picked below: its currency, unless one was chosen by hand.
  const [offered, setOffered] = useState(suggested);
  if (offered !== suggested) {
    setOffered(suggested);
    if (!place && currency === offered) setCurrency(suggested);
  }
  const [notes, setNotes] = useState(place?.notes ?? '');
  const [booked, setBooked] = useState(false);
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [reference, setReference] = useState('');

  const fields: PlaceFields = { name: text(name), url: parseLink(url), address: text(address), total: money(total, currency), notes: text(notes) };
  const [opened] = useState(fields);
  const close = useDiscardGuard(useChanged([name, url, address, total, total && currency, notes, booked, booked && checkIn, booked && checkOut, booked && reference]), { saving });

  const file = () => {
    const now = new Date().toISOString();
    const id = newPlaceId();
    save(
      (p) => (place ? editPlace(p, place.id, touched(opened, fields), now) : fileNewPlace(p, id, fields, booked ? { check_in_info: text(checkIn), check_out_info: text(checkOut), booking_reference: text(reference) } : null, now)),
      () => {
        if (!place) track({ name: 'accommodation_option_added' });
        close();
        showToast(place ? t('plans.saved') : booked ? t('stays.booked') : t('plans.placeAdded'));
      },
    );
  };
  // A cancelled booking, or one that came in meanwhile, may hold a deposit or a contact still needed.
  const submit = () => (booked && hasDetails(plan?.booking ?? null) ? askToReplace(t, file) : file());

  return (
    <>
      <Stack.Screen options={{ title, headerRight: () => <HeaderAction onPress={submit} label={t('common.save')} disabled={saving || !name.trim()} /> }} />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <Card>
          <TextRow label={t('stays.namePlaceholder')} value={name} onCommit={setName} live autoCapitalize="words" />
          <TextRow label={t('plans.link')} value={url} onCommit={setUrl} live keyboardType="url" autoCapitalize="none" />
          <TextRow label={t('plans.address')} value={address} onCommit={setAddress} live autoCapitalize="words" />
          <MoneyRow label={t('stays.totalPrice')} amount={total} currency={currency} suggested={suggested} onCommit={(a, c) => { setTotal(a); setCurrency(c); }} live last />
        </Card>

        {children}

        {!place && (
          <Card>
            <SwitchRow title={t('stays.alreadyBooked')} value={booked} onChange={(v) => { Haptics.selectionAsync(); setBooked(v); }} last />
          </Card>
        )}
        {booked && (
          <>
            <SectionLabel>{t('plans.atTheDoor')}</SectionLabel>
            <Card>
              <TextArea value={checkIn} onCommit={setCheckIn} live placeholder={t('stays.checkInPlaceholder')} />
              <TextArea value={checkOut} onCommit={setCheckOut} live placeholder={t('stays.checkOutPlaceholder')} />
              <TextRow label={t('stays.bookingNumber')} value={reference} onCommit={setReference} live autoCapitalize="characters" last />
            </Card>
          </>
        )}

        <Card>
          <TextArea value={notes} onCommit={setNotes} live placeholder={t('stays.notesPlaceholder')} last />
        </Card>
      </FormScrollView>
    </>
  );
}

function BookingForm({ title, plan, place, params }: { title: string; plan: AccommodationPlan; place: AccommodationOption | null; params: Params }) {
  const { t } = useTranslation();
  const { saving, save } = useSave(params);
  const b = plan.booking;
  const suggested = b?.currency ?? place?.currency ?? plan.requirements.currency ?? currencyForCountry(params.countryCode) ?? 'EUR';
  // The notes one sees are the ones one edits: the place's own, while the booking has none.
  // Settled when the form opens, or notes arriving by sync would count as typed.
  const [onPlace] = useState(!!place?.notes && !b?.notes);

  const [name, setName] = useState(place?.name ?? '');
  const [address, setAddress] = useState(exactAddress(b, place) ?? '');
  const [checkIn, setCheckIn] = useState(b?.check_in_info ?? '');
  const [checkOut, setCheckOut] = useState(b?.check_out_info ?? '');
  const [reference, setReference] = useState(b?.booking_reference ?? '');
  const [contact, setContact] = useState(b?.provider_contact ?? '');
  const [paid, setPaid] = useState(amountText(b?.price ?? null));
  const [currency, setCurrency] = useState(b?.price == null ? '' : b.currency ?? '');
  const [url, setUrl] = useState(b?.booking_url ?? '');
  const [notes, setNotes] = useState((onPlace ? place?.notes : b?.notes) ?? '');

  const booking: BookingFields = {
    booking_reference: text(reference),
    booking_url: parseLink(url),
    address: text(address),
    check_in_info: text(checkIn),
    check_out_info: text(checkOut),
    provider_contact: text(contact),
    paid: money(paid, currency),
    notes: onPlace ? null : text(notes),
  };
  const own = { name: text(name), notes: onPlace ? text(notes) : null };
  const [opened] = useState({ booking, own });
  const close = useDiscardGuard(useChanged([name, address, checkIn, checkOut, reference, contact, paid, paid && currency, url, notes]), { saving });

  const submit = () => save(
    (p) => {
      const next = editBooking(p, touched(opened.booking, booking));
      return place ? editPlace(next, place.id, touched(opened.own, own), new Date().toISOString()) : next;
    },
    () => {
      close();
      showToast(t('plans.saved'));
    },
  );

  return (
    <>
      <Stack.Screen options={{ title, headerRight: () => <HeaderAction onPress={submit} label={t('common.save')} disabled={saving || (!!place && !name.trim())} /> }} />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <SectionLabel>{t('plans.atTheDoor')}</SectionLabel>
        <Card>
          <TextRow label={t('plans.address')} value={address} onCommit={setAddress} live autoCapitalize="words" />
          <TextArea value={checkIn} onCommit={setCheckIn} live placeholder={t('stays.checkInPlaceholder')} />
          <TextArea value={checkOut} onCommit={setCheckOut} live placeholder={t('stays.checkOutPlaceholder')} />
          {b?.provider_contact ? <TextRow label={t('plans.contact')} value={contact} onCommit={setContact} live /> : null}
          <TextRow label={t('stays.bookingNumber')} value={reference} onCommit={setReference} live autoCapitalize="characters" last />
        </Card>

        {/* What was paid alone names itself. */}
        {place || b?.booking_url ? <SectionLabel>{t('plans.place')}</SectionLabel> : null}
        <Card>
          {place ? <TextRow label={t('plans.name')} value={name} onCommit={setName} live autoCapitalize="words" /> : null}
          {b?.booking_url ? <TextRow label={t('plans.link')} value={url} onCommit={setUrl} live keyboardType="url" autoCapitalize="none" /> : null}
          <MoneyRow label={t('plans.paid')} amount={paid} currency={currency} suggested={suggested} onCommit={(a, c) => { setPaid(a); setCurrency(c); }} live last />
        </Card>

        <Card>
          <TextArea value={notes} onCommit={setNotes} live placeholder={t('stays.notesPlaceholder')} last />
        </Card>
      </FormScrollView>
    </>
  );
}
