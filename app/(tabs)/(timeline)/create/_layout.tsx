import { Stack } from 'expo-router/stack';
import { sheetBackground, headerTransparent } from '../../../../constants/colors';
import { StepsGuard } from '../../../../hooks/useDiscardGuard';
import { freeTouches } from '../../../../components/TouchRelease';

export default function CreateTripStack() {
  return (
    <StepsGuard>
      <Stack
        screenListeners={freeTouches}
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
