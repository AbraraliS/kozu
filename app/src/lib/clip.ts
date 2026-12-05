// Copy a card or ID number; the clipboard is cleared again after 45 s if it still holds it.
import * as Clipboard from "expo-clipboard";
import { haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { verifyUser } from "./biometric";

export async function copySecret(label: string, value: string, check = true) {
  if (check && !(await verifyUser(`Copy ${label.toLowerCase()}`))) return;
  await Clipboard.setStringAsync(value, { android: { isSensitive: true } }); // hidden from the keyboard's clipboard preview and history
  haptic.light();
  toast(`${label} copied. Clears in 45 s.`);
  setTimeout(async () => {
    if ((await Clipboard.getStringAsync()) === value) Clipboard.setStringAsync("");
  }, 45_000);
}
