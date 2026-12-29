import { Stack } from 'expo-router/stack';
import { freeTouches } from '../../../components/TouchRelease';

export default function MapStack() {
  return (
    <Stack screenListeners={freeTouches}>
      <Stack.Screen
        name="index"
        options={{ headerShown: false }}
      />
    </Stack>
  );
}
