// Stand-ins for what lib/notifications.ts talks to: expo-notifications,
// AsyncStorage and expo-localization. One file, mapped to all three by
// scripts/test.mjs; the test drives and inspects them through `phone`.

interface Content {
  title: string;
  body: string;
}

export const phone = {
  sent: [] as Content[],
  storage: new Map<string, string>(),
  reset() {
    this.sent.length = 0;
    this.storage.clear();
  },
};

// ── expo-notifications ──
export function setNotificationHandler(): void {}
export async function getPermissionsAsync(): Promise<{ status: string }> {
  return { status: 'granted' };
}
export const requestPermissionsAsync = getPermissionsAsync;
export async function scheduleNotificationAsync(request: { content: Content }): Promise<string> {
  phone.sent.push({ title: request.content.title, body: request.content.body });
  return '';
}
export async function getAllScheduledNotificationsAsync(): Promise<[]> {
  return [];
}
export async function cancelScheduledNotificationAsync(): Promise<void> {}
export async function setNotificationChannelAsync(): Promise<void> {}
export const AndroidImportance = { DEFAULT: 3 };
export const SchedulableTriggerInputTypes = { DATE: 'date' };

// ── expo-localization ──
export function getLocales(): { languageCode: string }[] {
  return [{ languageCode: 'en' }];
}

// ── AsyncStorage ──
export default {
  getItem: async (key: string) => phone.storage.get(key) ?? null,
  setItem: async (key: string, value: string) => {
    phone.storage.set(key, value);
  },
  removeItem: async (key: string) => {
    phone.storage.delete(key);
  },
};
