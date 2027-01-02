import { getCalendars } from 'expo-localization';
import { Calendar as BaseCalendar, LocaleConfig, type CalendarProps } from 'react-native-calendars';
import { Colors } from '../constants/colors';
import { FontSize } from '../constants/typography';
import { useTranslation } from '../contexts/LanguageContext';

export type { CalendarProps, DateData } from 'react-native-calendars';

// The library's own default, '', is English.
LocaleConfig.locales.de = {
  monthNames: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
  monthNamesShort: ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sept', 'Okt', 'Nov', 'Dez'],
  dayNames: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'],
  dayNamesShort: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
  today: 'Heute',
};

const THEME = {
  calendarBackground: 'transparent',
  dayTextColor: Colors.text,
  monthTextColor: Colors.text,
  textSectionTitleColor: Colors.textSecondary,
  textDisabledColor: Colors.textTertiary,
  todayTextColor: Colors.text,
  arrowColor: Colors.text,
  textDayFontSize: FontSize.subheadline,
  textMonthFontSize: FontSize.callout,
  textMonthFontWeight: '600' as const,
  textDayHeaderFontSize: FontSize.caption1,
  textDayHeaderFontWeight: '600' as const,
};

/**
 * The calendar every date picker uses, in the app's language: German weeks
 * start on Monday, English ones where the phone's region starts them. It has
 * one look, so there is no theme to pass, and it opens from a `DateRow`.
 */
export function Calendar(props: Omit<CalendarProps, 'theme'>) {
  const { language } = useTranslation();
  const german = language === 'de';
  // Read while rendering, by the library itself, so it has to be set first.
  LocaleConfig.defaultLocale = german ? 'de' : '';
  // Counted from 1 = Sunday there, from 0 here. Null where the phone says nothing.
  const firstDay = german ? 1 : (getCalendars()[0]?.firstWeekday ?? 1) - 1;
  // The key: the library keeps the names of the weekdays it was mounted with.
  return <BaseCalendar key={language} firstDay={firstDay} theme={THEME} {...props} />;
}
