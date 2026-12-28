import { Stack } from 'expo-router/stack';
import { sheetBackground, headerTransparent } from '../../../../constants/colors';
import { StepsGuard } from '../../../../hooks/useDiscardGuard';

export default function CreateTripStack() {
  return (
    <StepsGuard>
      <Stack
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
