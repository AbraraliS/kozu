import { requireOptionalNativeModule } from "expo-modules-core";

/** What Android asked for: fill a login into an app or site, or save one that was just typed in. */
export type FillRequest = { mode: "fill" | "save"; pkg?: string; domain?: string; newPassword?: boolean; username?: string; password?: string };

const native = requireOptionalNativeModule<{
  request(): FillRequest | null;
  fill(username: string, password: string): void;
  close(): void;
  isEnabled(): boolean;
  openSettings(): void;
}>("KoshAutofill");

export const fillRequest = () => native?.request() ?? null;
/** Fill the chosen login into the app and close the Kozu window. */
export const fillWith = (username: string, password: string) => native?.fill(username, password);
export const closeFill = () => native?.close();
/** Is Kozu the phone's autofill service? */
export const autofillOn = () => { try { return !!native?.isEnabled(); } catch { return false; } };
/** Open Android's screen to choose Kozu as the autofill service. */
export const openAutofillSettings = () => native?.openSettings();
export const autofillSupported = () => !!native;
