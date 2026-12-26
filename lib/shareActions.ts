import { Alert } from 'react-native';
import * as Haptics from 'expo-haptics';
import { getJourneyWithLegs } from './database';
import { forgetFollowedJourneyWithDocuments } from './documents';
import { inviteUrl, leaveJourney, presentInvite, shareJourney, unshareJourney, type ShareableJourney } from './sharing';
import { showToast } from './toast';
import { errorText } from './i18n/errorText';
import { translate } from './i18n/translate';

/**
 * The three things the trip menus do about friends, with their dialogs.
 * Used from the trip list and from the trip itself, so the words are the
 * same in both places.
 */

/**
 * Hand the invite link to the share sheet. A trip already shared has its link
 * on the phone and opens the sheet at once; only the first invite asks the
 * server for one. `onLink` runs when the link is there, before the sheet.
 */
export async function inviteFriends(journey: ShareableJourney, onLink?: () => void): Promise<void> {
  try {
    const code = (await getJourneyWithLegs(journey.id))?.share_code;
    const url = code ? inviteUrl(code) : (await shareJourney(journey)).url;
    onLink?.();
    await presentInvite(journey, url);
  } catch (err: any) {
    showToast(errorText(err, translate('share.linkFailed')), 'error');
  }
}

/** Owner: the trip is private again; the friends' copies disappear. `onStart` runs once it was confirmed. */
export function stopSharing(journey: ShareableJourney, onStart?: () => void): Promise<void> {
  return new Promise((resolve) => {
    Alert.alert(translate('share.stopTitle'), translate('share.stopBody'), [
      { text: translate('common.cancel'), style: 'cancel', onPress: () => resolve() },
      {
        text: translate('plans.stopSharing'),
        style: 'destructive',
        onPress: async () => {
          onStart?.();
          try {
            await unshareJourney(journey);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            showToast(translate('comp.noLongerShared'));
          } catch (err: any) {
            showToast(errorText(err, translate('share.stopFailed')), 'error');
          }
          resolve();
        },
      },
    ]);
  });
}

/** Member: off the trip, on this phone and for the owner. */
export function leaveTrip(journey: ShareableJourney): Promise<void> {
  return new Promise((resolve) => {
    Alert.alert(translate('share.leaveTitle', { title: journey.title }), translate('share.leaveBody'), [
      { text: translate('common.cancel'), style: 'cancel', onPress: () => resolve() },
      {
        text: translate('share.leave'),
        style: 'destructive',
        onPress: async () => {
          try {
            if (journey.sync_id) {
              await leaveJourney(journey.sync_id);
              await forgetFollowedJourneyWithDocuments(journey.sync_id);
            }
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            showToast(translate('comp.leftTrip'));
          } catch (err: any) {
            showToast(errorText(err, translate('share.leaveFailed')), 'error');
          }
          resolve();
        },
      },
    ]);
  });
}
