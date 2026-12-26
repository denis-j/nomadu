import { Alert } from 'react-native';
import { updateJourneyTitle, type Journey } from './database';
import { translate } from './i18n/translate';

/** Ask for a trip's new name. The same from its card, its poster and its own page. */
export function renameTrip(journey: Pick<Journey, 'id' | 'title'>, onRenamed: () => void): void {
  Alert.prompt(translate('trip.renameTrip'), undefined, async (name) => {
    const next = (name ?? '').trim();
    if (!next || next === journey.title) return;
    await updateJourneyTitle(journey.id, next);
    onRenamed();
  }, 'plain-text', journey.title);
}
