// Fingerprint / face unlock. The vault key is stored in the Android Keystore (iOS Keychain) by
// expo-secure-store with requireAuthentication, so the system biometric prompt must pass before the
// key can be read. Adding a new fingerprint invalidates it; then the master password is needed.
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { fromB64, toB64 } from "./crypto";
import { SETTINGS_ID, away, getVaultKey, useVault } from "./vault";
import { toast } from "../ui/toast";

const KEY = "kosh.vaultkey.v1";
const OPTS: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  authenticationPrompt: "Unlock Kozu",
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export async function biometricAvailable() {
  const [hw, enrolled] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()]);
  return hw && enrolled;
}

export async function biometricEnabled() {
  return (await SecureStore.getItemAsync("kosh.bio.on")) === "1";
}

export async function enableBiometric() {
  const key = getVaultKey();
  if (!key) throw new Error("Unlock first.");
  await SecureStore.setItemAsync(KEY, toB64(key), OPTS);
  await SecureStore.setItemAsync("kosh.bio.on", "1");
}

export async function disableBiometric() {
  await SecureStore.deleteItemAsync(KEY, OPTS).catch(() => {});
  await SecureStore.deleteItemAsync("kosh.bio.on");
}

// ---------- Second check before a secret is shown, copied, edited, shared or filled ----------
// The vault being open is not enough: someone handed an unlocked phone must still pass the fingerprint (or the
// phone's own PIN) to see a password or card number. One pass covers 30 seconds of looking; locking forgets it.
const GRACE_MS = 30_000;
let verifiedAt = 0;
useVault.subscribe((s) => { if (s.status !== "open") verifiedAt = 0; });
export const markVerified = () => { verifiedAt = Date.now(); };

export async function verifyUser(reason = "Confirm it's you"): Promise<boolean> {
  if (__DEV__ && process.env.EXPO_PUBLIC_DEV_PASSWORD) return true; // emulator tests have no screen lock
  const mins = Number((useVault.getState().data.settings as any)?.[SETTINGS_ID]?.verifyGraceMin) || 0;
  const grace = mins > 0 ? Math.min(60, mins) * 60_000 : GRACE_MS;
  if (Date.now() - verifiedAt < grace) return true;
  const level = await LocalAuthentication.getEnrolledLevelAsync().catch(() => LocalAuthentication.SecurityLevel.NONE);
  if (level === LocalAuthentication.SecurityLevel.NONE) {
    toast("Set a screen lock on this phone first. Kozu asks for it before showing passwords.", { error: true });
    return false;
  }
  // Android's own prompt (BiometricPrompt): fingerprint or face, whichever the phone has set up ("weak" lets the
  // face unlock most phones have count too); no fingerprint or face set up means the phone's PIN, pattern or
  // password. The PIN screen is a system screen: away() keeps Kozu from locking behind it.
  const r = await away(() => LocalAuthentication.authenticateAsync({ promptMessage: reason, cancelLabel: "Cancel", disableDeviceFallback: false, biometricsSecurityLevel: "weak" }));
  if (r.success) verifiedAt = Date.now();
  return r.success;
}

/** Shows the system prompt; returns the vault key or null if cancelled / no longer valid. */
export async function biometricKey(): Promise<Uint8Array | null> {
  try {
    const b64 = await SecureStore.getItemAsync(KEY, OPTS);
    return b64 ? fromB64(b64) : null;
  } catch (e: any) {
    if (/invalidated|permanently|KeyPermanentlyInvalidated/i.test(String(e?.message))) await disableBiometric();
    return null;
  }
}
