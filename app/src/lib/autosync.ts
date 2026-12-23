// Keeps sync going while Kozu is open (lib/sync does the work; this file holds the React Native parts).
import { AppState } from "react-native";
import { syncNow } from "./sync";
import { onChange } from "./vault";

let timer: ReturnType<typeof setTimeout> | undefined;
export function startAutoSync() {
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => syncNow().catch(() => {}), 1500);
  };
  const off = onChange(soon);
  // Near-instant with the web app: changes go up 1.5 s after the last edit; while Kozu is on screen it looks for
  // changes from the web every minute, and at once when it comes back to the front. Nothing runs in the background.
  const iv = setInterval(() => { if (AppState.currentState === "active") syncNow().catch(() => {}); }, 60_000);
  const sub = AppState.addEventListener("change", (s) => { if (s === "active") soon(); });
  syncNow().catch(() => {});
  return () => {
    off();
    sub.remove();
    clearInterval(iv);
    clearTimeout(timer);
  };
}

