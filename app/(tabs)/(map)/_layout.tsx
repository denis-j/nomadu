import { Stack } from 'expo-router/stack';
import { stackEvents } from '../../../lib/stackEvents';

export default function MapStack() {
  return (
    <Stack screenListeners={stackEvents}>
      <Stack.Screen
        name="index"
        options={{ headerShown: false }}
      />
    </Stack>
  );
}
