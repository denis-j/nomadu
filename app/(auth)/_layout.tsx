import { Stack } from 'expo-router/stack';
import { stackEvents } from '../../lib/stackEvents';

export default function AuthLayout() {
  return (
    <Stack screenListeners={stackEvents} screenOptions={{ headerShown: false }}>
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="sign-up" />
      <Stack.Screen name="forgot-password" />
    </Stack>
  );
}
