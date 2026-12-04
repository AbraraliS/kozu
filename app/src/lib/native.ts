// Native Argon2id makes unlocking fast (pure JS Argon2 takes seconds on a phone).
import { nativeCrypto } from "../../modules/kosh-crypto";
import { fromB64, setNativeArgon2, toB64 } from "./crypto";
if (nativeCrypto) {
  setNativeArgon2(async (pw, salt, k) => fromB64(await nativeCrypto!.argon2id(toB64(pw), toB64(salt), k.m, k.t, k.p, 32)));
}
