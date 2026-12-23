// Light, dark or follow the phone. Kept outside the vault (it is not private) so the lock screen
// already wears the chosen look before unlock.
import * as SecureStore from "expo-secure-store";
import { Appearance, AppState } from "react-native";
import { create } from "zustand";
import { powerSaving, setSmooth } from "../../modules/kosh-display";
import { setWidgetGlass } from "../../modules/kosh-widget";

export type Look = "system" | "light" | "dark";
const KEY = "kosh.look";
const GLASS = "kosh.glass";
const SMOOTH = "kosh.smooth";
const BACKDROP = "kosh.backdrop";

export type Backdrop = "water" | "waves" | "plain";

const apply = (l: Look) => {
  try { Appearance.setColorScheme(l === "system" ? "unspecified" : l); } catch {}
};

export const useLook = create<{ look: Look; set(l: Look): void; /** Liquid glass, or the plain classic style. */ glass: boolean; setGlass(on: boolean): void; /** The screen's fastest rate and live blur; off: about 60 Hz and still glass, easier on the battery. */ smooth: boolean; setSmooth(on: boolean): void; /** The phone's battery saver is on: no live blur. */ saver: boolean; /** The lines behind the glass. */ backdrop: Backdrop; setBackdrop(b: Backdrop): void }>((set, get) => ({
  look: "system",
  set: (look) => {
    apply(look);
    set({ look });
    SecureStore.setItemAsync(KEY, look).catch(() => {});
  },
  smooth: true,
  saver: false,
  setSmooth: (smooth) => {
    set({ smooth });
    setSmooth(smooth);
    SecureStore.setItemAsync(SMOOTH, smooth ? "on" : "off").catch(() => {});
  },
  backdrop: "water",
  setBackdrop: (backdrop) => {
    set({ backdrop });
    SecureStore.setItemAsync(BACKDROP, backdrop).catch(() => {});
  },
  glass: true,
  setGlass: (glass) => {
    if (get().glass === glass) return;
    set({ glass });
    setWidgetGlass(glass); // home-screen widgets wear the same look
    SecureStore.setItemAsync(GLASS, glass ? "on" : "off").catch(() => {});
  },
}));

/** Read the saved choices once at start. */
export async function loadLook() {
  const saver = () => { const on = powerSaving(); if (on !== useLook.getState().saver) useLook.setState({ saver: on }); };
  saver();
  AppState.addEventListener("change", (a) => { if (a === "active") saver(); });
  SecureStore.getItemAsync(SMOOTH).then((v) => { if (v === "off") useLook.setState({ smooth: false }); setSmooth(v !== "off"); }).catch(() => setSmooth(true));
  SecureStore.getItemAsync(GLASS).then((g) => { if (g === "off") useLook.setState({ glass: false }); setWidgetGlass(g !== "off"); }).catch(() => {});
  SecureStore.getItemAsync(BACKDROP).then((b) => { if (b === "waves" || b === "plain") useLook.setState({ backdrop: b }); }).catch(() => {});
  const l = (await SecureStore.getItemAsync(KEY).catch(() => null)) as Look | null;
  if (l === "light" || l === "dark") { apply(l); useLook.setState({ look: l }); }
}
