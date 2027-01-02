import { Alert } from 'react-native';
import { updateJourneyTitle, type Journey } from './database';
import { errorText } from './i18n/errorText';
import { translate } from './i18n/translate';
import { showToast } from './toast';

/** Ask for a trip's new name. The same from its card, its poster and its own page. */
export function renameTrip(journey: Pick<Journey, 'id' | 'title'>, onRenamed: () => void): void {
  Alert.prompt(translate('trip.renameTrip'), undefined, async (name) => {
    const next = (name ?? '').trim();
    if (!next || next === journey.title) return;
    try {
      await updateJourneyTitle(journey.id, next);
    } catch (err) {
      showToast(errorText(err, translate('plans.couldNotSave')), 'error');
      return;
    }
    onRenamed();
  }, 'plain-text', journey.title);
}
