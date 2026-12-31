import { requireOptionalNativeModule } from "expo-modules-core";

type Native = {
  argon2id(passwordB64: string, saltB64: string, m: number, t: number, p: number, len: number): Promise<string>;
  pdfHash?(password: Uint8Array, salt: Uint8Array, user: Uint8Array): Uint8Array;
  deviceRisk?(): string[];
  showKeyboard?(): boolean;
};
/** Native Argon2id, or null where the module is not built in (tests, web). */
export const nativeCrypto = requireOptionalNativeModule<Native>("KoshCrypto");

/** The keyboard for the focused view (the writing page). Nothing happens on older builds. */
export function showKeyboard() {
  try { nativeCrypto?.showKeyboard?.(); } catch {}
}

/** "root", "debugger", "emulator": hints only (easy to hide), for a soft warning. Empty where unknown. */
export function deviceRisk(): string[] {
  try {
    const r = nativeCrypto?.deviceRisk?.();
    return Array.isArray(r) ? r.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
