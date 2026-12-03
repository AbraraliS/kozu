// Kosh encryption. Everything is encrypted here, on the device, before it is stored or synced.
// The sync server only ever sees what these functions return: ciphertext, wrapped keys, salts and
// KDF settings. Adapted from the Criza Desk vault (same author).
//
// Keys
//   vault key  random AES-256-GCM key, made once when the vault is created; encrypts every record.
//   KEK        key-encryption key that wraps the vault key:
//              - from the master password with Argon2id (64 MiB, 3 passes; PBKDF2 only as fallback),
//              - from the printable recovery key with HKDF (200 random bits),
//              - from a passkey/fingerprint with the WebAuthn PRF extension (device only).
//   sync token random 256-bit secret, encrypted with the vault key and stored in the key info, so
//              any device that can open the vault can also sign in to the sync server. The server
//              keeps only its SHA-256 hash.
// Records are AES-256-GCM with a fresh 96-bit IV per write. The record id is additional data, so a
// blob cannot be moved to another record. The record type lives inside the ciphertext.
//
// Only WebCrypto and hash-wasm (MIT, Argon2id in WebAssembly) are used.

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const dec = new TextDecoder();

export const FORMAT = "k1";
export const ARGON2_DEFAULT = Object.freeze({ alg: "argon2id", m: 65536, t: 3, p: 1 });
export const PBKDF2_DEFAULT = Object.freeze({ alg: "pbkdf2-sha256", i: 600000 });

export class VaultError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// ---------- Bytes ----------
export const randomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
export function toB64(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s) {
  const bin = atob(String(s));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const toB64url = (b) => toB64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const fromB64url = (s) => fromB64(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4));

const aadOf = (parts) => enc.encode(JSON.stringify(["kosh", FORMAT, ...parts]));
const pack = (iv, ct) => `${FORMAT}.${toB64(iv)}.${toB64(new Uint8Array(ct))}`;
function unpack(blob) {
  const [v, iv, ct] = String(blob || "").split(".");
  if (v !== FORMAT || !iv || !ct) throw new VaultError("format", "This data is not in a format Kosh understands.");
  return { iv: fromB64(iv), ct: fromB64(ct) };
}

// ---------- Vault key ----------
export const generateVaultKey = () => subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);

// A copy of the vault key that JavaScript can no longer read out.
export async function toWorkingKey(key) {
  if (!key.extractable) return key;
  const raw = new Uint8Array(await subtle.exportKey("raw", key));
  try {
    return await subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  } finally {
    raw.fill(0);
  }
}

async function wrap(vaultKey, kek, aad) {
  const iv = randomBytes(12);
  return pack(iv, await subtle.wrapKey("raw", vaultKey, kek, { name: "AES-GCM", iv, additionalData: aad }));
}
async function unwrap(blob, kek, aad, extractable) {
  const { iv, ct } = unpack(blob);
  try {
    return await subtle.unwrapKey("raw", ct, kek, { name: "AES-GCM", iv, additionalData: aad }, { name: "AES-GCM" }, extractable, ["encrypt", "decrypt"]);
  } catch {
    throw new VaultError("wrong_secret", "That did not open the vault.");
  }
}

// ---------- Master password ----------
const normalizePassword = (p) => String(p ?? "").normalize("NFKC");
let argonModule;
async function argon2() {
  argonModule ||= import("hash-wasm");
  return (await argonModule).argon2id;
}

export async function pickKdf() {
  try {
    const fn = await argon2();
    await fn({ password: "x", salt: new Uint8Array(16), parallelism: 1, iterations: 1, memorySize: 8, hashLength: 32, outputType: "binary" });
    return { ...ARGON2_DEFAULT };
  } catch {
    return { ...PBKDF2_DEFAULT };
  }
}

function checkKdf(kdf) {
  if (kdf?.alg === "argon2id" && Number.isInteger(kdf.m) && kdf.m >= 8 && kdf.m <= 1048576 && kdf.t >= 1 && kdf.t <= 20 && kdf.p >= 1 && kdf.p <= 8) return;
  if (kdf?.alg === "pbkdf2-sha256" && Number.isInteger(kdf.i) && kdf.i >= 100000 && kdf.i <= 10_000_000) return;
  throw new VaultError("kdf", "Unknown key settings.");
}

export async function passwordKek(password, salt, kdf) {
  checkKdf(kdf);
  const pw = enc.encode(normalizePassword(password));
  try {
    if (kdf.alg === "argon2id") {
      const fn = await argon2();
      const bytes = await fn({ password: pw, salt, parallelism: kdf.p, iterations: kdf.t, memorySize: kdf.m, hashLength: 32, outputType: "binary" });
      try {
        return await subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["wrapKey", "unwrapKey"]);
      } finally {
        bytes.fill(0);
      }
    }
    const base = await subtle.importKey("raw", pw, "PBKDF2", false, ["deriveKey"]);
    return await subtle.deriveKey({ name: "PBKDF2", salt, iterations: kdf.i, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
  } finally {
    pw.fill(0);
  }
}

export async function wrapForPassword(vaultKey, password, kdf) {
  const salt = randomBytes(16);
  const settings = kdf || (await pickKdf());
  const kek = await passwordKek(password, salt, settings);
  return { salt: toB64(salt), kdf: settings, wrapped: await wrap(vaultKey, kek, aadOf(["password"])) };
}

export async function unwrapWithPassword(record, password, { extractable = false } = {}) {
  const kek = await passwordKek(password, fromB64(record.salt), record.kdf);
  try {
    return await unwrap(record.wrapped, kek, aadOf(["password"]), extractable);
  } catch {
    throw new VaultError("wrong_password", "Wrong master password.");
  }
}

// ---------- Recovery key (Crockford base32, printed once) ----------
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function encodeCode(bytes, group) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31];
  return out.match(new RegExp(`.{1,${group}}`, "g")).join("-");
}
export function decodeCode(text, length) {
  const clean = String(text || "").toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  const out = [];
  let bits = 0;
  let value = 0;
  for (const ch of clean) {
    const v = CROCKFORD.indexOf(ch);
    if (v < 0) throw new VaultError("bad_code", "That code has a character that is not used in codes.");
    value = ((value << 5) | v) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  if (out.length !== length) throw new VaultError("bad_code", "That code is not the right length.");
  return new Uint8Array(out);
}

async function hkdfKek(secretBytes, salt, purpose) {
  const base = await subtle.importKey("raw", secretBytes, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode(`kosh/${FORMAT}/${purpose}`) }, base, { name: "AES-GCM", length: 256 }, false, ["wrapKey", "unwrapKey"]);
}

export const RECOVERY_BYTES = 25;
export async function createRecovery(vaultKey) {
  const bytes = randomBytes(RECOVERY_BYTES);
  const salt = randomBytes(16);
  const record = { salt: toB64(salt), wrapped: await wrap(vaultKey, await hkdfKek(bytes, salt, "recovery"), aadOf(["recovery"])) };
  const code = encodeCode(bytes, 5);
  bytes.fill(0);
  return { code, record };
}
export async function unwrapWithRecovery(record, code, { extractable = false } = {}) {
  const bytes = decodeCode(code, RECOVERY_BYTES);
  try {
    return await unwrap(record.wrapped, await hkdfKek(bytes, fromB64(record.salt), "recovery"), aadOf(["recovery"]), extractable);
  } catch (err) {
    if (err.code === "bad_code") throw err;
    throw new VaultError("wrong_recovery", "That recovery key does not open this vault.");
  } finally {
    bytes.fill(0);
  }
}

// ---------- Device unlock (passkey PRF output, 32 bytes) ----------
export async function wrapForDevice(vaultKey, prfBytes) {
  const salt = randomBytes(16);
  return { salt: toB64(salt), wrapped: await wrap(vaultKey, await hkdfKek(prfBytes, salt, "device"), aadOf(["device"])) };
}
export async function unwrapForDevice(record, prfBytes) {
  return unwrap(record.wrapped, await hkdfKek(prfBytes, fromB64(record.salt), "device"), aadOf(["device"]), false);
}

// ---------- Records ----------
export async function encryptJson(vaultKey, id, value) {
  const iv = randomBytes(12);
  const ct = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: aadOf(["record", String(id)]) }, vaultKey, enc.encode(JSON.stringify(value)));
  return pack(iv, ct);
}
export async function decryptJson(vaultKey, id, blob) {
  const { iv, ct } = unpack(blob);
  let plain;
  try {
    plain = await subtle.decrypt({ name: "AES-GCM", iv, additionalData: aadOf(["record", String(id)]) }, vaultKey, ct);
  } catch {
    throw new VaultError("tampered", "A record could not be decrypted: it was changed or does not belong to this vault.");
  }
  return JSON.parse(dec.decode(plain));
}

export async function sha256B64(bytes) {
  return toB64(new Uint8Array(await subtle.digest("SHA-256", bytes)));
}

export const newId = () => globalThis.crypto.randomUUID();

// ---------- Password generator (for notes / card PIN ideas) ----------
const SETS = { lower: "abcdefghijkmnopqrstuvwxyz", upper: "ABCDEFGHJKLMNPQRSTUVWXYZ", digits: "23456789", symbols: "!@#$%^&*()-_=+?" };
function pick(set) {
  const limit = 256 - (256 % set.length);
  for (;;) {
    const [b] = randomBytes(1);
    if (b < limit) return set[b % set.length];
  }
}
export function generatePassword(length = 20) {
  const sets = Object.values(SETS);
  const all = sets.join("");
  for (;;) {
    const out = Array.from({ length }, () => pick(all));
    if (sets.every((s) => out.some((ch) => s.includes(ch)))) return out.join("");
  }
}
