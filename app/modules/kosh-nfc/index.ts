import { requireOptionalNativeModule } from "expo-modules-core";

export type NfcCard = { number: string; expiry: string; network: string; holder: string; label?: string };
type Native = { state(): "on" | "off" | "none"; readCard(): Promise<NfcCard>; cancel(): void };

/** The NFC card reader, or null where it is not built in (tests, older builds). */
export const nfc = requireOptionalNativeModule<Native>("KoshNfc");
