// Copy a card or ID number; the clipboard is cleared again after 45 s if it still holds it.
import * as Clipboard from "expo-clipboard";
import { AppState } from "react-native";
import { haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { verifyUser } from "./biometric";

export const CLEAR_AFTER_MS = 45_000;

/** Clear a copied secret after `ms`. Android 10+ does not let an app in the background read the clipboard
 *  (the read comes back empty), so when Kozu is not in front it clears without checking: wiping something
 *  copied in the last few seconds is better than leaving a password there. */
export function clearClipboardLater(value: string, ms = CLEAR_AFTER_MS) {
  setTimeout(async () => {
    try {
      if (AppState.currentState !== "active") return void (await Clipboard.setStringAsync(""));
      if ((await Clipboard.getStringAsync()) === value) await Clipboard.setStringAsync("");
    } catch {}
  }, ms);
}

export async function copySecret(label: string, value: string, check = true): Promise<boolean> {
  if (check && !(await verifyUser(`Copy ${label.toLowerCase()}`))) return false;
  await Clipboard.setStringAsync(value, { android: { isSensitive: true } }); // hidden from the keyboard's clipboard preview and history
  haptic.light();
  toast(`${label} copied. Clears in 45 s.`);
  clearClipboardLater(value);
  return true;
}
