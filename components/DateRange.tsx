import { useState } from 'react';
import * as Haptics from 'expo-haptics';
import type { DateData } from './Calendar';
import { DateRow } from './visaForm';
import { Colors } from '../constants/colors';
import { useTranslation } from '../contexts/LanguageContext';
import { parseDate } from '../lib/database';
import { addDays, countDays, eachDay, formatDay } from '../lib/days';

const RANGE_BG = 'rgba(0,0,0,0.08)';

/** The days of a stay, as the calendar marks them. */
function stayMarks(start: string, end: string) {
  const markedDates: Record<string, { startingDay: boolean; endingDay: boolean; color: string; textColor: string }> = {};
  eachDay(parseDate(start), parseDate(end), (day) => {
    const edge = day === start || day === end;
    markedDates[day] = { startingDay: day === start, endingDay: day === end, color: edge ? Colors.text : RANGE_BG, textColor: edge ? Colors.white : Colors.text };
  });
  return { markingType: 'period' as const, markedDates };
}

/**
 * Arrival and departure, two rows inside a Card that open their calendar. The
 * one way to say when a stay is, whether it is planned, changed or long past.
 */
export function DateRange({ start, end, onChange, asks, lockStart, fixedLength, ongoing, minDate, maxDate, last }: {
  /** YYYY-MM-DD, like `end`. */
  start: string;
  end: string;
  onChange: (start: string, end: string) => void;
  /** For a page that is there to ask for the dates: the calendar is open, and goes on from the first to the second. */
  asks?: boolean;
  /** The arrival follows from the stop before. */
  lockStart?: boolean;
  /** The departure follows from the arrival. */
  fixedLength?: boolean;
  /** Still there: no departure to choose. */
  ongoing?: boolean;
  minDate?: string;
  maxDate?: string;
  last?: boolean;
}) {
  const { t } = useTranslation();
  const [picking, setPicking] = useState<'start' | 'end' | null>(!asks ? null : lockStart ? 'end' : 'start');
  const toggle = (which: 'start' | 'end') => () => setPicking((open) => (open === which ? null : which));
  const marks = stayMarks(start, ongoing ? start : end);

  /** Another first day moves the stay, as in the phone's own calendar: it keeps its length. */
  const pickStart = ({ dateString }: DateData) => {
    Haptics.selectionAsync();
    const moved = addDays(dateString, Math.max(1, countDays(parseDate(start), parseDate(end))) - 1);
    onChange(dateString, maxDate && moved > maxDate ? maxDate : moved);
    setPicking(asks && !ongoing && !fixedLength ? 'end' : null);
  };
  const pickEnd = ({ dateString }: DateData) => {
    Haptics.selectionAsync();
    onChange(start, dateString);
    setPicking(null);
  };

  return (
    <>
      <DateRow
        label={t('stopInfo.arrival')}
        value={formatDay(start)}
        open={picking === 'start'}
        onToggle={lockStart ? undefined : toggle('start')}
        calendar={{ current: start, minDate, maxDate, onDayPress: pickStart, ...marks }}
        last={last && ongoing}
      />
      {!ongoing && (
        <DateRow
          label={t('stopInfo.departure')}
          value={formatDay(end)}
          open={picking === 'end'}
          onToggle={fixedLength ? undefined : toggle('end')}
          calendar={{ current: end, minDate: start, maxDate, onDayPress: pickEnd, ...marks }}
          last={last}
        />
      )}
    </>
  );
}
