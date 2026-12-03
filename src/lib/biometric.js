// Fingerprint / face / screen-lock unlock with a passkey and the WebAuthn PRF extension.
// The passkey gives a secret only after the user verifies on the device; that secret wraps the
// vault key for this device only. Nothing about it is synced.
import { randomBytes, toB64, fromB64, toB64url, fromB64url } from "./crypto.js";

export async function biometricAvailable() {
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

export async function registerPasskey() {
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { name: "Kosh", id: location.hostname },
      user: { id: randomBytes(16), name: "Kosh vault", displayName: "Kosh vault" },
      challenge: randomBytes(32),
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" },
      extensions: { prf: {} },
    },
  });
  if (!cred.getClientExtensionResults().prf?.enabled) {
    throw new Error("This phone's passkeys cannot unlock Kosh (no PRF support). Use your password.");
  }
  const prfSalt = randomBytes(32);
  const credentialId = toB64url(new Uint8Array(cred.rawId));
  const bytes = await evalPrf(credentialId, toB64(prfSalt));
  return { credentialId, prfSalt: toB64(prfSalt), bytes };
}

export async function evalPrf(credentialId, prfSaltB64) {
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      allowCredentials: [{ type: "public-key", id: fromB64url(credentialId) }],
      userVerification: "required",
      extensions: { prf: { eval: { first: fromB64(prfSaltB64) } } },
    },
  });
  const out = assertion.getClientExtensionResults().prf?.results?.first;
  if (!out) throw new Error("Fingerprint unlock did not return a key on this phone.");
  return new Uint8Array(out);
}
