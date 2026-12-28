import { useCallback } from 'react';
import { Alert } from 'react-native';
import * as Haptics from 'expo-haptics';
import { showActionSheet } from '../lib/actionSheet';
import type { Journey } from '../lib/database';
import { deleteJourneyWithDocuments } from '../lib/documents';
import { inviteFriends, leaveTrip, stopSharing } from '../lib/shareActions';
import { renameTrip } from '../lib/renameTrip';
import { warmUpInvite } from '../lib/sharing';
import { useTranslation } from '../contexts/LanguageContext';

/**
 * What a long press on a trip offers, the same for its card in the Plan tab
 * and its poster in the album. One's own trip can be shared, unshared, renamed
 * and deleted; a friend's can be left, and renamed by those who plan along. `onChanged` runs after any of them.
 */
export function useJourneyMenu(onChanged: () => void): (journey: Journey) => void {
  const { t } = useTranslation();
  return useCallback((journey: Journey) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const invite = t('plans.inviteFriends');
    const stop = t('plans.stopSharing');
    const rename = t('trip.rename');
    const leave = t('plans.leaveTrip');
    const remove = t('plans.deleteTrip');
    const followed = !!journey.shared_owner_uid;
    if (!followed && !journey.share_code) warmUpInvite();
    const options = followed
      ? [...(journey.shared_can_edit === 1 ? [rename] : []), leave, t('common.cancel')]
      : [invite, ...(journey.share_code ? [stop] : []), rename, remove, t('common.cancel')];
    showActionSheet(
      { options, destructiveButtonIndex: options.length - 2, cancelButtonIndex: options.length - 1, title: journey.title },
      (i) => {
        const choice = options[i];
        if (choice === invite) inviteFriends(journey).then(onChanged);
        else if (choice === stop) stopSharing(journey).then(onChanged);
        else if (choice === rename) renameTrip(journey, onChanged);
        else if (choice === leave) leaveTrip(journey).then(onChanged);
        // Same question as on the trip screen: stops and documents go with
        // it, and there is no undo.
        else if (choice === remove) {
          Alert.alert(t('plans.deleteTripTitle'), t('plans.deleteTripBody'), [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('common.delete'), style: 'destructive', onPress: () => { deleteJourneyWithDocuments(journey.id).then(onChanged); } },
          ]);
        }
      },
    );
  }, [onChanged, t]);
}
