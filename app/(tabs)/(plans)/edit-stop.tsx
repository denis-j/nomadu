import { useCallback, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { systemColor } from '../../../constants/colors';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Calendar, type DateData } from '../../../components/Calendar';
import * as Haptics from 'expo-haptics';
import { MissingRoute } from '../../../components/MissingRoute';
import { StopSummary } from '../../../components/StopSummary';
import { TransportPicker } from '../../../components/TransportPicker';
import { getJourneyWithLegs, updateJourneyLeg, parseDate, type TransportType } from '../../../lib/database';
import { cityCoords } from '../../../lib/geocoding';
import { getCountryCode } from '../../../utils/geography';
import { showToast } from '../../../lib/toast';
import { errorText } from '../../../lib/i18n/errorText';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../hooks/useDiscardGuard';
import { FormCard, FormField } from '../../../components/FormField';
import { Typography, FontSize } from '../../../constants/typography';
import { HeaderAction } from '../../../components/HeaderAction';

type Params = {
  legId: string;
  journeyId: string;
  country: string;
  city: string;
  start: string;
  end: string;
  transport: string;
  notes?: string;
  /** '1' when the start is fixed by the previous stop and only the length is chosen. */
  lockStart?: string;
};

const fmtDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const RANGE_COLOR = '#000000';
const RANGE_BG = 'rgba(0,0,0,0.08)';

export default function EditStopScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<Params>();
  const complete = !!params.start && !!params.end && !!params.legId;

  const today = fmtDate(new Date());
  const initialStart = parseDate(params.start ?? today);
  const initialEnd = parseDate(params.end ?? today);

  const [startDate, setStartDate] = useState(initialStart);
  const [endDate, setEndDate] = useState(initialEnd);
  const [pickingEnd, setPickingEnd] = useState(false);
  const [transport, setTransport] = useState<TransportType>((params.transport as TransportType) || 'flight');
  const [notes, setNotes] = useState(params.notes || '');
  const [saving, setSaving] = useState(false);
  const close = useDiscardGuard(useChanged([fmtDate(startDate), fmtDate(endDate), transport, notes]), { saving });


  // ─── Calendar ───────────────────────────────────────────────────────────────

  // Stops chain: every stop after the first starts the day after the
  // previous one ends, so here only the last day is up for choosing.
  const lockStart = params.lockStart === '1';

  const handleDayPress = (day: DateData) => {
    const d = parseDate(day.dateString);
    if (lockStart) {
      if (d < startDate) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        return;
      }
      Haptics.selectionAsync();
      setEndDate(d);
      return;
    }
    Haptics.selectionAsync();
    if (!pickingEnd) {
      setStartDate(d);
      setEndDate(d);
      setPickingEnd(true);
    } else {
      if (d < startDate) {
        setEndDate(startDate);
        setStartDate(d);
      } else {
        setEndDate(d);
      }
      setPickingEnd(false);
    }
  };

  const markedDates = useMemo(() => {
    const marks: Record<string, any> = {};
    const start = fmtDate(startDate);
    const end = fmtDate(endDate);
    if (start === end) {
      marks[start] = { startingDay: true, endingDay: true, color: RANGE_COLOR, textColor: '#fff' };
    } else {
      const cursor = new Date(startDate);
      const endD = new Date(endDate);
      while (cursor <= endD) {
        const key = fmtDate(cursor);
        const isStart = key === start;
        const isEnd = key === end;
        marks[key] = {
          startingDay: isStart,
          endingDay: isEnd,
          color: isStart || isEnd ? RANGE_COLOR : RANGE_BG,
          textColor: isStart || isEnd ? '#fff' : '#000',
        };
        cursor.setDate(cursor.getDate() + 1);
      }
    }
    return marks;
  }, [startDate, endDate]);

  // ─── Save ───────────────────────────────────────────────────────────────────

  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      const code = getCountryCode(params.country);
      // The place cannot be changed here, so it keeps its spot on the map:
      // looked up again, a village moved or, offline, lost its pin.
      const leg = (await getJourneyWithLegs(Number(params.journeyId)))?.legs.find((l) => l.id === Number(params.legId));
      const coords = leg?.latitude != null && leg.longitude != null
        ? { latitude: leg.latitude, longitude: leg.longitude }
        : await cityCoords(params.city, params.country, code);
      await updateJourneyLeg(
        Number(params.legId),
        params.city,
        params.country,
        code,
        fmtDate(startDate),
        fmtDate(endDate),
        transport,
        notes.trim() || null,
        coords?.latitude,
        coords?.longitude,
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      close();
      showToast(t('plans.stopUpdated'));
    } catch (err) {
      showToast(errorText(err, t('plans.couldNotSave')), 'error');
      setSaving(false);
    }
  }, [params, startDate, endDate, transport, notes, close, t]);

  if (!complete) return <MissingRoute title={t('nav.editStop')} message={t('plans.stopGone')} />;

  return (
    <>
      <Stack.Screen
        options={{
          title: t('nav.editStop'),
          headerRight: () => <HeaderAction onPress={handleSave} label={t('plans.saveStop')} disabled={saving} />,
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <StopSummary city={params.city} country={params.country} start={startDate} end={endDate} />

        {/* Calendar */}
        <Text style={styles.sectionTitle}>{t('plans.dates')}</Text>
        <Text style={styles.hint}>
          {lockStart
            ? t('plans.startSetByPrev')
            : pickingEnd ? t('plans.tapEndDate') : t('plans.tapStartDate')}
        </Text>
        <View style={styles.calendarCard}>
          <Calendar
            current={fmtDate(startDate)}
            markingType="period"
            markedDates={markedDates}
            onDayPress={handleDayPress}
            theme={{
              todayTextColor: '#000',
              arrowColor: '#000',
              textDayFontSize: 15,
              textMonthFontSize: 16,
              textMonthFontWeight: '600',
              textDayHeaderFontSize: 12,
              textDayHeaderFontWeight: '600',
            }}
          />
        </View>

        {/* Transport */}
        <Text style={styles.sectionTitle}>{t('plans.transport')}</Text>
        <TransportPicker value={transport} onChange={setTransport} />

        {/* Notes */}
        <Text style={styles.sectionTitle}>{t('plans.notes')}</Text>
        <FormCard>
          <FormField
            placeholder={t('plans.stopNotesPlaceholder')}
            value={notes}
            onChangeText={setNotes}
            multiline
          />
        </FormCard>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 20,
    gap: 16,
    paddingBottom: 60,
  },
  sectionTitle: { ...Typography.sectionLabel },
  hint: {
    fontSize: FontSize.footnote,
    color: systemColor('tertiaryLabel'),
    marginTop: -8,
  },
  calendarCard: {
    backgroundColor: systemColor('secondarySystemGroupedBackground'),
    borderRadius: 14,
    borderCurve: 'continuous',
    overflow: 'hidden',
    padding: 4,
  },
});
