// Light, dark or follow the phone. Kept outside the vault (it is not private) so the lock screen
// already wears the chosen look before unlock.
import * as SecureStore from "expo-secure-store";
import { Appearance } from "react-native";
import { create } from "zustand";

export type Look = "system" | "light" | "dark";
const KEY = "kosh.look";

const apply = (l: Look) => {
  try { Appearance.setColorScheme(l === "system" ? "unspecified" : l); } catch {}
};

export const useLook = create<{ look: Look; set(l: Look): void }>((set) => ({
  look: "system",
  set: (look) => {
    apply(look);
    set({ look });
    SecureStore.setItemAsync(KEY, look).catch(() => {});
  },
}));

/** Read the saved choice once at start. */
export async function loadLook() {
  const l = (await SecureStore.getItemAsync(KEY).catch(() => null)) as Look | null;
  if (l === "light" || l === "dark") { apply(l); useLook.setState({ look: l }); }
}
