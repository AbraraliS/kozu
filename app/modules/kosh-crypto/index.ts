import { requireOptionalNativeModule } from "expo-modules-core";

type Native = { argon2id(passwordB64: string, saltB64: string, m: number, t: number, p: number, len: number): Promise<string> };
/** Native Argon2id, or null where the module is not built in (tests, web). */
export const nativeCrypto = requireOptionalNativeModule<Native>("KoshCrypto");
