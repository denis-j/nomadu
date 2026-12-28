import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { FormScrollView } from '../../../components/FormScrollView';
import { MoneyRow, TextArea, TextRow, amountText, parseAmount, parseLink, parseRating, ratingText } from '../../../components/accommodationForm';
import { MissingRoute } from '../../../components/MissingRoute';
import { Card, SectionLabel, visaFormStyles } from '../../../components/visaForm';
import { useAccommodation } from '../../../hooks/useAccommodations';
import { addAccommodationOption, startAccommodation, updateAccommodationOption, type LocalAccommodation } from '../../../lib/accommodations';
import { addOption, createPlan, type AccommodationOption } from '../../../lib/accommodationModel';
import { currencyForCountry } from '../../../lib/currencies';
import { showToast } from '../../../lib/toast';
import { track } from '../../../lib/analytics';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../hooks/useDiscardGuard';
import { HeaderAction } from '../../../components/HeaderAction';
import { errorText } from '../../../lib/i18n/errorText';

type Params = {
  stopSyncId: string;
  journeySyncId: string;
  start: string;
  end: string;
  countryCode: string;
  city: string;
  /** An existing option: the same form, filled in. */
  optionId?: string;
};

/**
 * A place found, as a form like the others: what and where, what it costs,
 * how it is rated, notes. Saved with the checkmark; the plan is created on
 * the first save if there is none.
 */
export default function StayOptionEditSheet() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const complete = !!params.stopSyncId && !!params.journeySyncId && !!params.start && !!params.end;
  const { plan, loaded } = useAccommodation(params.stopSyncId);
  const existing = params.optionId ? plan?.options.find((o) => o.id === params.optionId) ?? null : null;

  if (!complete) return <MissingRoute title={t('plans.place')} message={t('plans.stayGone')} />;
  if (!loaded) return <Stack.Screen options={{ title: params.optionId ? t('plans.editPlace') : t('plans.addPlace') }} />;
  if (params.optionId && !existing) return <MissingRoute title={t('plans.place')} message={t('plans.placeGone')} />;
  return <Form key={existing?.id ?? 'new'} plan={plan} existing={existing} params={params} />;
}

function Form({ plan, existing, params }: { plan: LocalAccommodation | null; existing: AccommodationOption | null; params: Params }) {
  const { t } = useTranslation();
  const suggested = existing?.currency ?? plan?.requirements.currency ?? currencyForCountry(params.countryCode) ?? 'EUR';

  const [name, setName] = useState(existing?.name ?? '');
  const [platform, setPlatform] = useState(existing?.platform ?? '');
  const [url, setUrl] = useState(existing?.url ?? '');
  const [address, setAddress] = useState(existing?.address ?? '');
  const [perNight, setPerNight] = useState(amountText(existing?.price_per_night ?? null));
  const [total, setTotal] = useState(amountText(existing?.total_price ?? null));
  const [currency, setCurrency] = useState(existing?.currency ?? '');
  const [rating, setRating] = useState(existing ? ratingText(existing.rating, existing.rating_scale) : '');
  const [score, setScore] = useState(amountText(existing?.score ?? null));
  const [notes, setNotes] = useState(existing?.notes ?? '');
  const [risks, setRisks] = useState(existing?.risks ?? '');
  const [saving, setSaving] = useState(false);
  const close = useDiscardGuard(useChanged([name, platform, url, address, perNight, total, (perNight || total) && currency, rating, score, notes, risks]), { saving });

  const save = async () => {
    if (saving) return;
    if (!name.trim()) {
      showToast(t('plans.giveNameError'), 'error');
      return;
    }
    setSaving(true);
    try {
      const input = {
        name,
        platform: platform.trim() || null,
        url: parseLink(url),
        address: address.trim() || null,
        price_per_night: parseAmount(perNight, currency.trim()),
        total_price: parseAmount(total, currency.trim()),
        currency: currency.trim() || null,
        ...parseRating(rating, existing?.rating_scale ?? 5),
        score: parseAmount(score),
        notes: notes.trim() || null,
        risks: risks.trim() || null,
        last_checked_at: new Date().toISOString(),
      };
      if (!plan) {
        const stop = { start_date: params.start, end_date: params.end };
        // Refused here, before there is a plan: a place that could not be saved left the stop on "searching".
        addOption(createPlan(params.journeySyncId, { id: params.stopSyncId, ...stop }), input, 'new');
        await startAccommodation(params.journeySyncId, { sync_id: params.stopSyncId, ...stop });
      }
      if (existing) {
        await updateAccommodationOption(params.stopSyncId, existing.id, input);
      } else {
        await addAccommodationOption(params.stopSyncId, input);
        track({ name: 'accommodation_option_added' });
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
      showToast(existing ? t('plans.saved') : t('plans.placeAdded'));
    } catch (err: any) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      setSaving(false);
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: existing ? t('plans.editPlace') : t('plans.addPlace'),
          headerRight: () => <HeaderAction onPress={save} label={t('common.save')} disabled={saving || !name.trim()} />,
        }}
      />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <SectionLabel>{t('plans.place')}</SectionLabel>
        <Card>
          <TextRow label={t('plans.name')} value={name} onCommit={setName} live autoCapitalize="words" />
          <TextRow label={t('plans.whereListed')} value={platform} onCommit={setPlatform} live autoCapitalize="words" />
          <TextRow label={t('plans.link')} value={url} onCommit={setUrl} live keyboardType="url" autoCapitalize="none" />
          <TextRow label={t('plans.address')} value={address} onCommit={setAddress} live last />
        </Card>

        {/* What a person compares by. Fees, reviews and cancellation stay what an agent filed. */}
        <SectionLabel>{t('plans.priceRating')}</SectionLabel>
        <Card>
          <MoneyRow label={t('plans.perNight')} amount={perNight} currency={currency} suggested={suggested} onCommit={(a, c) => { setPerNight(a); setCurrency(c); }} live />
          <MoneyRow label={t('plans.total')} amount={total} currency={currency} suggested={suggested} onCommit={(a, c) => { setTotal(a); setCurrency(c); }} live />
          <TextRow label={t('plans.rating')} value={rating} onCommit={setRating} live keyboardType="numbers-and-punctuation" />
          <TextRow label={t('plans.yourScore')} value={score} onCommit={setScore} live keyboardType="decimal-pad" last />
        </Card>

        <SectionLabel>{t('plans.notes')}</SectionLabel>
        <Card>
          <TextArea value={notes} onCommit={setNotes} live placeholder={t('plans.notes')} />
          <TextArea value={risks} onCommit={setRisks} live placeholder={t('plans.risks')} last />
        </Card>
      </FormScrollView>
    </>
  );
}
