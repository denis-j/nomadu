import { Stack } from 'expo-router/stack';
import { sheetBackground, headerTransparent } from '../../../../constants/colors';
import { StepsGuard } from '../../../../hooks/useDiscardGuard';
import { stackEvents } from '../../../../lib/stackEvents';

export default function CreateTripStack() {
  return (
    <StepsGuard>
      <Stack
        screenListeners={stackEvents}
        screenOptions={{
          headerBackButtonDisplayMode: 'minimal',
          headerShadowVisible: false,
          headerTransparent,
          contentStyle: { backgroundColor: sheetBackground },
        }}
      />
    </StepsGuard>
  );
}
