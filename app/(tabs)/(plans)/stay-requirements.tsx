import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { FormScrollView } from '../../../components/FormScrollView';
import { MoneyRow, TextRow, amountText, parseAmount } from '../../../components/accommodationForm';
import { areasText } from '../../../components/stayText';
import { GlassPill } from '../../../components/GlassPill';
import { MissingRoute } from '../../../components/MissingRoute';
import { Card, SectionLabel, visaFormStyles } from '../../../components/visaForm';
import { Colors } from '../../../constants/colors';
import { Typography } from '../../../constants/typography';
import { useAccommodation } from '../../../hooks/useAccommodations';
import { changeAccommodation, type LocalAccommodation } from '../../../lib/accommodations';
import { EMPTY_REQUIREMENTS, KNOWN_AMENITIES, updatePlan } from '../../../lib/accommodationModel';
import { touched } from '../../../lib/stayPlan';
import { showToast } from '../../../lib/toast';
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
};

/**
 * What the search checks for, reached from its foot: the budget, the area and
 * what the place must have. Only what was touched is saved; wishes an agent
 * wrote beyond that stay as they are.
 */
export default function StayRequirementsSheet() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const complete = !!params.stopSyncId && !!params.journeySyncId && !!params.start && !!params.end;
  const { plan, loaded } = useAccommodation(params.stopSyncId);

  if (!complete) return <MissingRoute title={t('finder.needs')} message={t('plans.stayGone')} />;
  if (!loaded) return <Stack.Screen options={{ title: t('finder.needs') }} />;
  // Not keyed by the plan's version: a sync arriving while typing emptied the form.
  return <Form key={params.stopSyncId} plan={plan} params={params} />;
}

function Form({ plan, params }: { plan: LocalAccommodation | null; params: Params }) {
  const { t } = useTranslation();
  const req = plan?.requirements ?? EMPTY_REQUIREMENTS;
  // The one the search shows its prices in.
  const suggested = req.currency ?? 'EUR';

  const [budget, setBudget] = useState(amountText(req.budget_per_night));
  const [currency, setCurrency] = useState(req.currency ?? '');
  const [areas, setAreas] = useState(areasText(req.areas));
  const [amenities, setAmenities] = useState<string[]>(req.amenities);
  const [entire, setEntire] = useState(req.type === 'apartment' || req.type === 'condo');
  const [saving, setSaving] = useState(false);

  const fields = { budget: { amount: parseAmount(budget, currency), currency: currency || null }, areas, amenities, entire };
  const [opened] = useState(fields);
  const close = useDiscardGuard(useChanged([entire, budget, budget && currency, areas, [...amenities].sort()]), { saving });

  const toggleAmenity = (key: string) => {
    Haptics.selectionAsync();
    setAmenities((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const now = touched(opened, fields);
      const requirements = {
        ...(now.budget && { budget_per_night: now.budget.amount, currency: now.budget.amount === null ? req.currency : now.budget.currency }),
        ...(now.areas !== undefined && { areas }),
        ...(now.amenities && { amenities }),
        ...(now.entire !== undefined && { type: entire ? 'apartment' : null }),
      };
      if (Object.keys(requirements).length) {
        await changeAccommodation(params.journeySyncId, { sync_id: params.stopSyncId, start_date: params.start, end_date: params.end }, (p) => updatePlan(p, { requirements }));
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
      showToast(t('plans.saved'));
    } catch (err: any) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      setSaving(false);
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: t('finder.needs'),
          headerRight: () => <HeaderAction onPress={save} label={t('common.save')} disabled={saving} />,
        }}
      />
      <FormScrollView contentContainerStyle={visaFormStyles.content}>
        <SectionLabel>{t('plans.budgetArea')}</SectionLabel>
        <Card>
          <MoneyRow label={t('plans.perNight')} amount={budget} currency={currency} suggested={suggested} onCommit={(a, c) => { setBudget(a); setCurrency(c); }} live />
          <TextRow label={t('plans.area')} value={areas} onCommit={setAreas} live autoCapitalize="words" last />
        </Card>

        <SectionLabel>{t('plans.needs')}</SectionLabel>
        <View style={styles.pillRow}>
          <GlassPill active={entire} onPress={() => { Haptics.selectionAsync(); setEntire((v) => !v); }}>
            <Text style={[styles.pillLabel, entire && styles.pillLabelActive]}>{t('stays.entirePlace')}</Text>
          </GlassPill>
          {KNOWN_AMENITIES.map((a) => {
            const on = amenities.includes(a.key);
            return (
              <GlassPill key={a.key} active={on} onPress={() => toggleAmenity(a.key)}>
                <Text style={[styles.pillLabel, on && styles.pillLabelActive]}>{t(`amenities.${a.key}`)}</Text>
              </GlassPill>
            );
          })}
        </View>
      </FormScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pillLabel: { ...Typography.label, fontWeight: '600' },
  pillLabelActive: { color: Colors.white },
});
