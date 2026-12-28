import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, ScrollView, StyleSheet, TextInput, View, type ScrollViewProps } from 'react-native';

/** Air between the field and the keyboard. */
const GAP = 24;

/**
 * The ScrollView of a form: the field being typed in stays above the keyboard.
 * Not `automaticallyAdjustKeyboardInsets`: for a field with a "Done" key above
 * the number pad React Native scrolls by the whole height of the keyboard, also
 * when the field was in sight, and so pushes it off the top. Only on iOS, like
 * that setting.
 */
export function FormScrollView({ children, ...props }: ScrollViewProps) {
  const scroll = useRef<ScrollView>(null);
  const content = useRef<View>(null);
  const [inset, setInset] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const willShow = Keyboard.addListener('keyboardWillShow', (e) => {
      const top = e.endCoordinates.screenY;
      scroll.current?.getNativeScrollRef()?.measureInWindow((_x, y, _w, h) => setInset(Math.max(0, y + h - top)));
    });
    const didShow = Keyboard.addListener('keyboardDidShow', (e) => {
      const top = e.endCoordinates.screenY;
      TextInput.State.currentlyFocusedInput()?.measureInWindow((_x, y, _w, h) => {
        const hidden = y + h + GAP - top;
        if (hidden <= 0) return;
        // How far it is scrolled now: the content's top against the frame's.
        scroll.current?.getNativeScrollRef()?.measureInWindow((_sx, frameTop) => {
          content.current?.measureInWindow((_cx, contentTop) => {
            scroll.current?.scrollTo({ y: frameTop - contentTop + hidden, animated: true });
          });
        });
      });
    });
    const willHide = Keyboard.addListener('keyboardWillHide', () => setInset(0));
    return () => {
      willShow.remove();
      didShow.remove();
      willHide.remove();
    };
  }, []);

  return (
    <ScrollView
      ref={scroll}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      {...props}
      contentInset={{ bottom: inset }}
      scrollIndicatorInsets={{ bottom: inset }}
    >
      <View ref={content} pointerEvents="none" collapsable={false} style={StyleSheet.absoluteFill} />
      {children}
    </ScrollView>
  );
}
