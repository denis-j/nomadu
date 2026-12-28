// lib/location.ts needs the real types of Expo and Firebase, which only the
// app has and checks it against. scripts/test.mjs maps this name to the file.
declare module '@app/location' {
  export function foregroundLocationCheck(): Promise<boolean>;
}
