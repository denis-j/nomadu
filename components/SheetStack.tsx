import { Stack } from 'expo-router/stack';
import { sheetBackground, headerTransparent } from '../constants/colors';
import { InnerSheet } from '../hooks/useDiscardGuard';
import { stackEvents } from '../lib/stackEvents';

/**
 * The pages inside one sheet: a thing and the form that edits it, or the steps
 * of adding one. The sheet stays where it is, its pages slide, and each has its
 * title and its button in the same bar. Steps sit in a `StepsGuard` around it.
 */
export function SheetStack() {
  return (
    <InnerSheet.Provider value>
      <Stack
        screenListeners={stackEvents}
        screenOptions={{
          headerBackButtonDisplayMode: 'minimal',
          headerShadowVisible: false,
          headerTransparent,
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
    </InnerSheet.Provider>
  );
}
