import { ActionSheetIOS, Alert, Platform, type AlertButton } from 'react-native';
import { translate } from './i18n/translate';

interface Options {
  title?: string;
  message?: string;
  options: string[];
  destructiveButtonIndex?: number;
  cancelButtonIndex?: number;
}

/**
 * The menu from the bottom, called like `ActionSheetIOS` itself. That one
 * throws on Android, where the choices come as an alert instead: it holds
 * three buttons, so a longer list goes on behind "More".
 */
export function showActionSheet(options: Options, onPick: (index: number) => void): void {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(options, onPick);
    return;
  }
  const choices: AlertButton[] = options.options
    .map((text, i) => ({ text, onPress: () => onPick(i) }))
    .filter((_, i) => i !== options.cancelButtonIndex);
  // A tap beside the alert or the back button is the cancel.
  const show = (rest: AlertButton[]) =>
    Alert.alert(
      options.title ?? '',
      options.message,
      rest.length <= 3 ? rest : [...rest.slice(0, 2), { text: translate('common.more'), onPress: () => show(rest.slice(2)) }],
      { cancelable: true, onDismiss: () => { if (options.cancelButtonIndex !== undefined) onPick(options.cancelButtonIndex); } },
    );
  show(choices);
}
