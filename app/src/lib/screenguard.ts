// Screenshots, screen recording and the recent-apps picture. Blocked unless the owner allows them on this phone
// (Settings › Security); kept on the phone, never synced, and the lock screen stays blocked either way.
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";
import { setSecure } from "../../modules/kosh-display";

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

/** The window starts blocked (plugins/with-secure-window) and is checked again each time Kozu comes to the front. */
export const blockScreen = (on: boolean) => setSecure(on);
