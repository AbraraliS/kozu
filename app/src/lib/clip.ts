// Copy a card or ID number; the clipboard is cleared again after 45 s if it still holds it.
import * as Clipboard from "expo-clipboard";
import { haptic } from "../ui/kit";
import { toast } from "../ui/toast";

export async function copySecret(label: string, value: string) {
  await Clipboard.setStringAsync(value);
  haptic.light();
  toast(`${label} copied. Clears in 45 s.`);
  setTimeout(async () => {
    if ((await Clipboard.getStringAsync()) === value) Clipboard.setStringAsync("");
  }, 45_000);
}
