import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { Calendar, type DateData } from '../../../components/Calendar';
import * as Haptics from 'expo-haptics';
import { Card, SectionLabel } from '../../../components/visaForm';
import { Colors } from '../../../constants/colors';
import { Typography, FontSize } from '../../../constants/typography';
import { guideById, guideDays } from '../../../constants/guides';
import { parseDate } from '../../../lib/database';
import { createTripFromGuide } from '../../../lib/guides';
import { useTranslation } from '../../../contexts/LanguageContext';
import { useChanged, useDiscardGuard } from '../../../hooks/useDiscardGuard';
import { HeaderAction } from '../../../components/HeaderAction';
import { appLocale } from '../../../lib/i18n/locale';

const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const human = (d: Date) => d.toLocaleDateString(appLocale(), { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

const RANGE_COLOR = '#000000';
const RANGE_BG = 'rgba(0,0,0,0.08)';

/**
 * When does it start? The one thing a guide cannot know.
 *
 * The route's stops keep their spacing; picking the first day shifts the
 * whole thing, so the calendar shows what the trip would cover before it
 * is created.
 */
export default function GuideStartScreen() {
  const { t, countryName } = useTranslation();
  const router = useRouter();
  const navigation = useNavigation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const guide = guideById(id);

  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const [start, setStart] = useState(tomorrow);
  const [busy, setBusy] = useState(false);
  useDiscardGuard(useChanged([fmt(start)]), { saving: busy });

  const days = guide ? guideDays(guide) : 0;
  const end = useMemo(() => {
    const d = new Date(start);
    d.setDate(d.getDate() + Math.max(days - 1, 0));
    return d;
  }, [start, days]);

  const marked = useMemo(() => {
    const marks: Record<string, any> = {};
    const cursor = new Date(start);
    while (cursor <= end) {
      const key = fmt(cursor);
      const isStart = key === fmt(start);
      const isEnd = key === fmt(end);
      marks[key] = {
        startingDay: isStart,
        endingDay: isEnd,
        color: isStart || isEnd ? RANGE_COLOR : RANGE_BG,
        textColor: isStart || isEnd ? '#fff' : '#000',
      };
      cursor.setDate(cursor.getDate() + 1);
    }
    return marks;
  }, [start, end]);

  const create = async () => {
    if (!guide || busy) return;
    setBusy(true);
    try {
      const journeyId = await createTripFromGuide(guide, start);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // Swiped away while saving, it would take the place of the page below.
      if (navigation.isFocused()) router.replace(`/(tabs)/(plans)/${journeyId}` as any);
    } catch (err) {
      console.error('Failed to create trip from guide:', err);
      setBusy(false);
    }
  };

  if (!guide) return <Stack.Screen options={{ title: t('nav.startDate') }} />;

  return (
    <>
      <Stack.Screen
        options={{
          title: t('nav.startDate'),
          headerRight: () => <HeaderAction onPress={create} label={t('plans.createTrip')} disabled={busy} />,
        }}
      />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <View style={styles.head}>
          <Text style={styles.place}>{countryName(guide.country)}</Text>
          <Text style={styles.span}>
            {human(start)} – {human(end)} · {days} {days === 1 ? t('plans.day') : t('plans.days')}
          </Text>
        </View>

        <SectionLabel>{t('plans.firstDay')}</SectionLabel>
        <Card>
          <Calendar
            current={fmt(start)}
            minDate={fmt(new Date())}
            markingType="period"
            markedDates={marked}
            onDayPress={(day: DateData) => {
              Haptics.selectionAsync();
              setStart(parseDate(day.dateString));
            }}
            theme={{
              backgroundColor: 'transparent',
              calendarBackground: 'transparent',
              textSectionTitleColor: '#8E8E93',
              dayTextColor: '#000',
              todayTextColor: '#000',
              monthTextColor: '#000',
              textMonthFontWeight: '700',
              textDayFontSize: 16,
              textMonthFontSize: 17,
              textDayHeaderFontSize: 13,
              textDisabledColor: '#C7C7CC',
              arrowColor: '#000',
            }}
          />
        </Card>
        <Text style={styles.foot}>{t('comp.guideKeepsOrder')}</Text>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 14, paddingBottom: 80 },
  head: { gap: 2, paddingHorizontal: 4 },
  place: { ...Typography.titleSmall, fontSize: FontSize.body },
  span: { ...Typography.bodySmall, color: Colors.textSecondary },
  foot: { ...Typography.bodySmall, color: Colors.textTertiary, paddingHorizontal: 4 },
});
