import { useCallback } from 'react';
import { ActionSheetIOS, Alert } from 'react-native';
import * as Haptics from 'expo-haptics';
import type { Journey } from '../lib/database';
import { deleteJourneyWithDocuments } from '../lib/documents';
import { inviteFriends, leaveTrip, stopSharing } from '../lib/shareActions';
import { useTranslation } from '../contexts/LanguageContext';

/**
 * What a long press on a trip offers, the same for its card in the Plan tab
 * and its poster in the album. A friend's trip can only be left; one's own
 * can be shared, unshared, deleted. `onChanged` runs after any of them.
 */
export function useJourneyMenu(onChanged: () => void): (journey: Journey) => void {
  const { t } = useTranslation();
  return useCallback((journey: Journey) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (journey.shared_owner_uid) {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: [t('plans.leaveTrip'), t('common.cancel')], destructiveButtonIndex: 0, cancelButtonIndex: 1, title: journey.title },
        (i) => { if (i === 0) leaveTrip(journey).then(onChanged); },
      );
      return;
    }
    const options = [t('plans.inviteFriends'), ...(journey.share_code ? [t('plans.stopSharing')] : []), t('plans.deleteTrip'), t('common.cancel')];
    ActionSheetIOS.showActionSheetWithOptions(
      { options, destructiveButtonIndex: options.length - 2, cancelButtonIndex: options.length - 1, title: journey.title },
      (i) => {
        if (i === 0) inviteFriends(journey).then(onChanged);
        else if (journey.share_code && i === 1) stopSharing(journey).then(onChanged);
        // Same question as on the trip screen: stops and documents go with
        // it, and there is no undo.
        else if (i === options.length - 2) {
          Alert.alert(t('plans.deleteTripTitle'), t('plans.deleteTripBody'), [
            { text: t('common.cancel'), style: 'cancel' },
            { text: t('common.delete'), style: 'destructive', onPress: () => { deleteJourneyWithDocuments(journey.id).then(onChanged); } },
          ]);
        }
      },
    );
  }, [onChanged, t]);
}
