// Screenshots, screen recording and the recent-apps picture. Blocked unless the owner allows them on this phone
// (Settings › Security); kept on the phone, never synced, and the lock screen stays blocked either way.
import * as ScreenCapture from "expo-screen-capture";
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";

const KEY = "kosh.screenshots";
export const useScreenGuard = create<{ allowed: boolean }>(() => ({ allowed: false }));

export async function loadScreenGuard() {
  const v = await SecureStore.getItemAsync(KEY).catch(() => null);
  useScreenGuard.setState({ allowed: v === "1" });
}
export async function allowScreenshots(allowed: boolean) {
  if (allowed) await SecureStore.setItemAsync(KEY, "1");
  else await SecureStore.deleteItemAsync(KEY);
  useScreenGuard.setState({ allowed });
}

let blocked: boolean | null = null;
let work: Promise<unknown> = Promise.resolve();
/** One change after the other, so locking right after unlocking always ends blocked. */
export function blockScreen(on: boolean) {
  if (on === blocked) return work;
  blocked = on;
  work = work.then(() => (on ? ScreenCapture.preventScreenCaptureAsync("kosh") : ScreenCapture.allowScreenCaptureAsync("kosh"))).catch(() => { blocked = null; });
  return work;
}
