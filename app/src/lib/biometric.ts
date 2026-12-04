// Fingerprint / face unlock. The vault key is stored in the Android Keystore (iOS Keychain) by
// expo-secure-store with requireAuthentication, so the system biometric prompt must pass before the
// key can be read. Adding a new fingerprint invalidates it; then the master password is needed.
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { fromB64, toB64 } from "./crypto";
import { getVaultKey } from "./vault";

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
