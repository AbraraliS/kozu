// Native Argon2id makes unlocking fast (pure JS Argon2 takes seconds on a phone).
import { nativeCrypto } from "../../modules/kosh-crypto";
import { fromB64, offerNativePdfHash, setNativeArgon2, toB64 } from "./crypto";
if (nativeCrypto) {
  setNativeArgon2(async (pw, salt, k) => fromB64(await nativeCrypto!.argon2id(toB64(pw), toB64(salt), k.m, k.t, k.p, 32)));
  offerNativePdfHash(() => (nativeCrypto!.pdfHash ? (pw, salt, user) => nativeCrypto!.pdfHash!(pw, salt, user) : null));
}

// The phone-bound half of the password key (see vault.setDeviceSecret): 32 random bytes kept by
// expo-secure-store, encrypted by a key in the Android Keystore that never leaves the phone's chip.
import * as SecureStore from "expo-secure-store";
import { randomBytes } from "./crypto";
import { setDeviceSecret } from "./vault";
const DEVICE = "kosh.device.v1";
setDeviceSecret(async (create) => {
  let v = await SecureStore.getItemAsync(DEVICE);
  if (!v && create) {
    v = toB64(randomBytes(32));
    await SecureStore.setItemAsync(DEVICE, v, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    // Bind only to a secret that reads back the same: a failed write must never lock the vault.
    if ((await SecureStore.getItemAsync(DEVICE)) !== v) return null;
  }
  return v ? fromB64(v) : null;
});
