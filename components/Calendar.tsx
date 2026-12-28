import { getCalendars } from 'expo-localization';
import { Calendar as BaseCalendar, LocaleConfig, type CalendarProps } from 'react-native-calendars';
import { useTranslation } from '../contexts/LanguageContext';

export type { DateData } from 'react-native-calendars';

// The library's own default, '', is English.
LocaleConfig.locales.de = {
  monthNames: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
  monthNamesShort: ['Jan', 'Feb', 'März', 'Apr', 'Mai', 'Juni', 'Juli', 'Aug', 'Sept', 'Okt', 'Nov', 'Dez'],
  dayNames: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'],
  dayNamesShort: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
  today: 'Heute',
};

/**
 * The calendar every date picker uses, in the app's language: German weeks
 * start on Monday, English ones where the phone's region starts them.
 */
export function Calendar(props: CalendarProps) {
  const { language } = useTranslation();
  const german = language === 'de';
  // Read while rendering, by the library itself, so it has to be set first.
  LocaleConfig.defaultLocale = german ? 'de' : '';
  // Counted from 1 = Sunday there, from 0 here. Null where the phone says nothing.
  const firstDay = german ? 1 : (getCalendars()[0]?.firstWeekday ?? 1) - 1;
  // The key: the library keeps the names of the weekdays it was mounted with.
  return <BaseCalendar key={language} firstDay={firstDay} {...props} />;
}
