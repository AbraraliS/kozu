// Kozu encryption. Everything is encrypted here, on the phone, before it is stored or synced.
// The sync server only ever sees what these functions return: ciphertext, wrapped keys, salts and
// KDF settings. Same "k1" format as the first (web) version of Kozu, so old backups and the
// existing sync server keep working.
//
// Keys
//   vault key  random 256-bit AES-GCM key, made once when the vault is created; encrypts every record.
//   KEK        key that wraps the vault key:
//              - from the master password with Argon2id,
//              - from the printable recovery key with HKDF (200 random bits).
//              Daily unlock uses the fingerprint: the vault key sits in the Android Keystore
//              (expo-secure-store with requireAuthentication), never in plain storage.
//   sync token random 256-bit secret, encrypted with the vault key inside the key info, so any
//              device that can open the vault can also sign in to the sync server.
// Records are AES-256-GCM with a fresh 96-bit IV per write; the record id is additional data, so
// a blob cannot be moved to another record.
//
// Audited pure-JS primitives from @noble (MIT): AES-GCM, Argon2id, HKDF, PBKDF2, SHA-256.

import { cbc, gcm } from "@noble/ciphers/aes.js";
import { argon2idAsync } from "@noble/hashes/argon2.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256, sha384, sha512 } from "@noble/hashes/sha2.js";
import { hmac } from "@noble/hashes/hmac.js";
import { md5, sha1 } from "@noble/hashes/legacy.js";

const enc = new TextEncoder();
const dec = new TextDecoder();

export const FORMAT = "k1";
/** Phone default: Argon2id 32 MiB, 3 passes (between OWASP's minimum and the web version's 64 MiB). */
export const ARGON2_PHONE = Object.freeze({ alg: "argon2id", m: 32768, t: 3, p: 1 }) as Kdf;

/** Bitwarden's default: Argon2id 64 MiB, 3 passes, 4 lanes. Used when the phone has native Argon2 (every
 *  build since 1.2), and vaults made with the lighter setting move up to it on the next password unlock. */
export const ARGON2_STRONG = Object.freeze({ alg: "argon2id", m: 65536, t: 3, p: 4 }) as Kdf;

export type Kdf = { alg: "argon2id"; m: number; t: number; p: number } | { alg: "pbkdf2-sha256"; i: number };
/** `bound`: the key from the password is mixed with a secret held by this phone's security chip (Android
 *  Keystore), so a copy of the database cannot be tried against passwords anywhere else. */
export type PasswordRecord = { salt: string; kdf: Kdf; wrapped: string; bound?: boolean };
export type SaltedRecord = { salt: string; wrapped: string };
export type VaultKey = Uint8Array;

export class VaultError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

// ---------- Bytes ----------
export const randomBytes = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s: string): Uint8Array {
  const bin = atob(String(s));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export const toB64url = (b: Uint8Array) => toB64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const fromB64url = (s: string) =>
  fromB64(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4));

const aadOf = (parts: string[]) => enc.encode(JSON.stringify(["kosh", FORMAT, ...parts]));
const pack = (iv: Uint8Array, ct: Uint8Array) => `${FORMAT}.${toB64(iv)}.${toB64(ct)}`;
function unpack(blob: string) {
  const [v, iv, ct] = String(blob || "").split(".");
  if (v !== FORMAT || !iv || !ct) throw new VaultError("format", "This data is not in a format Kozu understands.");
  return { iv: fromB64(iv), ct: fromB64(ct) };
}

function seal(key: Uint8Array, plain: Uint8Array, aad: Uint8Array) {
  const iv = randomBytes(12);
  return pack(iv, gcm(key, iv, aad).encrypt(plain));
}
function open(key: Uint8Array, blob: string, aad: Uint8Array) {
  const { iv, ct } = unpack(blob);
  return gcm(key, iv, aad).decrypt(ct);
}

// ---------- Vault key ----------
export const generateVaultKey = (): VaultKey => randomBytes(32);

function unwrap(blob: string, kek: Uint8Array, aad: Uint8Array, code = "wrong_secret", msg = "That did not open the vault.") {
  try {
    const key = open(kek, blob, aad);
    if (key.length !== 32) throw new Error("size");
    return key;
  } catch {
    throw new VaultError(code, msg);
  } finally {
    kek.fill(0);
  }
}

// ---------- Master password ----------
const normalizePassword = (p: string) => String(p ?? "").normalize("NFKC");

function checkKdf(kdf: Kdf) {
  if (kdf?.alg === "argon2id" && Number.isInteger(kdf.m) && kdf.m >= 8 && kdf.m <= 1048576 && kdf.t >= 1 && kdf.t <= 20 && kdf.p >= 1 && kdf.p <= 8) return;
  if (kdf?.alg === "pbkdf2-sha256" && Number.isInteger(kdf.i) && kdf.i >= 100000 && kdf.i <= 10_000_000) return;
  throw new VaultError("kdf", "Unknown key settings.");
}

/** A faster Argon2id from native code (set by the app at start-up). Must give the same bytes. */
type Argon2Fn = (pw: Uint8Array, salt: Uint8Array, kdf: { m: number; t: number; p: number }) => Promise<Uint8Array>;
let nativeArgon2: Argon2Fn | null = null;
export const setNativeArgon2 = (fn: Argon2Fn | null) => (nativeArgon2 = fn);
/** The setting for a new or changed password: strong with native Argon2, lighter in pure JS (tests, old builds). */
export const defaultKdf = (): Kdf => (nativeArgon2 ? ARGON2_STRONG : ARGON2_PHONE);
/** Is this setting weaker than the one this phone would choose now? */
export function weakerKdf(k: Kdf) {
  const want = defaultKdf();
  if (want.alg !== "argon2id") return false;
  if (k.alg !== "argon2id") return true;
  return k.m < want.m || k.t < want.t;
}

export async function passwordKek(password: string, salt: Uint8Array, kdf: Kdf, onProgress?: (p: number) => void) {
  checkKdf(kdf);
  const pw = enc.encode(normalizePassword(password));
  try {
    if (kdf.alg === "argon2id") {
      if (nativeArgon2) {
        onProgress?.(0.5);
        const k = await nativeArgon2(pw, salt, kdf);
        onProgress?.(1);
        return k;
      }
      return await argon2idAsync(pw, salt, { t: kdf.t, m: kdf.m, p: kdf.p, dkLen: 32, asyncTick: 16, maxmem: 2 ** 31, onProgress });
    }
    return await pbkdf2Async(sha256, pw, salt, { c: kdf.i, dkLen: 32, asyncTick: 16 });
  } finally {
    pw.fill(0);
  }
}

export async function wrapForPassword(vaultKey: VaultKey, password: string, kdf: Kdf = defaultKdf(), onProgress?: (p: number) => void): Promise<PasswordRecord> {
  const salt = randomBytes(16);
  const kek = await passwordKek(password, salt, kdf, onProgress);
  try {
    return { salt: toB64(salt), kdf, wrapped: seal(kek, vaultKey, aadOf(["password"])) };
  } finally {
    kek.fill(0);
  }
}

/** The password key mixed with the phone's chip secret: both are needed. */
function bindKek(kek: Uint8Array, device: Uint8Array) {
  const out = hkdf(sha256, kek, device, enc.encode(`kosh/${FORMAT}/bound`), 32);
  kek.fill(0);
  return out;
}

/** One Argon2id run gives two wrappings of the vault key with the same salt: `portable` (password only, for
 *  the sync server and a new phone) and `bound` (password + this phone's chip secret, the only one kept on the
 *  phone in the clear). */
export async function wrapPasswordPair(vaultKey: VaultKey, password: string, device: Uint8Array | null, kdf: Kdf = defaultKdf(), onProgress?: (p: number) => void) {
  const salt = randomBytes(16);
  const kek = await passwordKek(password, salt, kdf, onProgress);
  try {
    const portable: PasswordRecord = { salt: toB64(salt), kdf, wrapped: seal(kek, vaultKey, aadOf(["password"])) };
    if (!device) return { portable, bound: null };
    const bk = bindKek(kek.slice(), device);
    const bound: PasswordRecord = { salt: toB64(salt), kdf, wrapped: seal(bk, vaultKey, aadOf(["password", "bound"])), bound: true };
    bk.fill(0);
    return { portable, bound };
  } finally {
    kek.fill(0);
  }
}

export async function unwrapWithPassword(record: PasswordRecord, password: string, onProgress?: (p: number) => void, device?: Uint8Array | null) {
  if (record.bound && !device) throw new VaultError("device", "This phone's security key is missing. Open with your recovery key.");
  const kek = await passwordKek(password, fromB64(record.salt), record.kdf, onProgress);
  if (record.bound) return unwrap(record.wrapped, bindKek(kek, device!), aadOf(["password", "bound"]), "wrong_password", "Wrong master password.");
  return unwrap(record.wrapped, kek, aadOf(["password"]), "wrong_password", "Wrong master password.");
}

// ---------- Recovery key (Crockford base32, shown once) ----------
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export function encodeCode(bytes: Uint8Array, group: number) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += CROCKFORD[(value << (5 - bits)) & 31];
  return out.match(new RegExp(`.{1,${group}}`, "g"))!.join("-");
}
export function decodeCode(text: string, length: number) {
  const clean = String(text || "").toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  const out: number[] = [];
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

const hkdfKek = (secret: Uint8Array, salt: Uint8Array, purpose: string) =>
  hkdf(sha256, secret, salt, enc.encode(`kosh/${FORMAT}/${purpose}`), 32);

export const RECOVERY_BYTES = 25;
export function createRecovery(vaultKey: VaultKey) {
  const bytes = randomBytes(RECOVERY_BYTES);
  const salt = randomBytes(16);
  const kek = hkdfKek(bytes, salt, "recovery");
  const record: SaltedRecord = { salt: toB64(salt), wrapped: seal(kek, vaultKey, aadOf(["recovery"])) };
  kek.fill(0);
  const code = encodeCode(bytes, 5);
  bytes.fill(0);
  return { code, record };
}
export function unwrapWithRecovery(record: SaltedRecord, code: string) {
  const bytes = decodeCode(code, RECOVERY_BYTES);
  try {
    return unwrap(record.wrapped, hkdfKek(bytes, fromB64(record.salt), "recovery"), aadOf(["recovery"]), "wrong_recovery", "That recovery key does not open this vault.");
  } finally {
    bytes.fill(0);
  }
}

// ---------- Records ----------
export function encryptJson(vaultKey: VaultKey, id: string, value: unknown) {
  return seal(vaultKey, enc.encode(JSON.stringify(value)), aadOf(["record", String(id)]));
}
export function decryptJson<T = any>(vaultKey: VaultKey, id: string, blob: string): T {
  let plain: Uint8Array;
  try {
    plain = open(vaultKey, blob, aadOf(["record", String(id)]));
  } catch (e) {
    if (e instanceof VaultError) throw e;
    throw new VaultError("tampered", "A record could not be decrypted: it was changed or does not belong to this vault.");
  }
  return JSON.parse(dec.decode(plain));
}

/** Encrypt raw bytes (photos). Same envelope, different additional data. */
export function encryptBytes(vaultKey: VaultKey, id: string, bytes: Uint8Array) {
  return seal(vaultKey, bytes, aadOf(["file", String(id)]));
}
export function decryptBytes(vaultKey: VaultKey, id: string, blob: string) {
  try {
    return open(vaultKey, blob, aadOf(["file", String(id)]));
  } catch {
    throw new VaultError("tampered", "A file could not be decrypted.");
  }
}

export const sha256B64 = (bytes: Uint8Array) => toB64(sha256(bytes));

/** A seal over the key info (wrapped keys, sync token, date), made with a key only the vault key gives. A sync
 *  server, or anyone who takes it over, cannot make one, so it cannot swap in other wrapped keys to lock the
 *  owner out or roll a password change back. */
export function keyinfoMac(vaultKey: VaultKey, info: { vaultId?: string; password?: unknown; recovery?: unknown; syncToken?: string; changedAt?: number; totp?: string }) {
  const k = hkdfKek(vaultKey, new Uint8Array(0), "keyinfo-mac");
  try {
    return toB64(hmac(sha256, k, enc.encode(JSON.stringify([info.vaultId, info.password, info.recovery, info.syncToken, info.changedAt || 0, info.totp || null]))));
  } finally {
    k.fill(0);
  }
}
export function keyinfoOk(vaultKey: VaultKey, info: any) {
  if (!info?.mac) return false;
  const want = keyinfoMac(vaultKey, info);
  let diff = want.length ^ String(info.mac).length;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ String(info.mac).charCodeAt(i);
  return diff === 0;
}

export function newId(): string {
  const b = randomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// Password strength (0..4), cheap estimate for the setup screen.
export function strength(p: string) {
  let s = 0;
  if (p.length >= 10) s++;
  if (p.length >= 14) s++;
  if (/[a-z]/.test(p) && /[A-Z0-9]/.test(p)) s++;
  if (/[^a-zA-Z0-9]/.test(p) || p.split(/\s+/).length >= 3) s++;
  return Math.min(4, s);
}

// ---------- Password manager helpers ----------

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** Base32 (RFC 4648) as used by authenticator apps; spaces and lower case allowed. */
export function fromBase32(text: string) {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new VaultError("bad-secret", "That 2FA key has letters an authenticator key cannot have.");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

/** The 6-digit code an authenticator app shows (TOTP, SHA-1, 30 s), and seconds left. Accepts a bare key or an
 *  otpauth:// link. */
export function totp(secret: string, now = Date.now(), digits = 6, period = 30) {
  const m = secret.match(/[?&]secret=([^&]+)/i);
  const key = fromBase32(m ? decodeURIComponent(m[1]) : secret);
  const counter = Math.floor(now / 1000 / period);
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) { msg[i] = c & 255; c = Math.floor(c / 256); }
  const h = hmac(sha1, key, msg);
  const o = h[h.length - 1] & 15;
  const bin = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return { code: String(bin % 10 ** digits).padStart(digits, "0"), left: period - (Math.floor(now / 1000) % period) };
}

/** A new authenticator (TOTP) key: 160 random bits in base32, as authenticator apps expect. */
export function newTotpSecret() {
  const b = randomBytes(20);
  let bits = 0, value = 0, out = "";
  for (const x of b) {
    value = (value << 8) | x;
    bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  b.fill(0);
  return out;
}
/** Is this the code the authenticator shows now (one step of clock drift either way)? */
export function totpOk(secret: string, code: string, now = Date.now()) {
  const c = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return false;
  return [-1, 0, 1].some((d) => totp(secret, now + d * 30_000).code === c);
}

/** A value only a holder of the vault key can make (for the sync server: joining a phone, resetting 2FA). */
export const vaultDerived = (vaultKey: VaultKey, purpose: string) => toB64url(hkdfKek(vaultKey, new Uint8Array(0), purpose));

/** A strong random password from the phone's secure random source (no modulo bias). */
export function makePassword(length = 18, opts: { digits?: boolean; symbols?: boolean } = { digits: true, symbols: true }) {
  const sets = ["abcdefghijkmnopqrstuvwxyz", "ABCDEFGHJKLMNPQRSTUVWXYZ", ...(opts.digits !== false ? ["23456789"] : []), ...(opts.symbols !== false ? ["!@#$%&*-_+=?"] : [])];
  const all = sets.join("");
  const pick = (chars: string) => {
    for (;;) {
      const b = randomBytes(1)[0];
      if (b < 256 - (256 % chars.length)) return chars[b % chars.length];
    }
  };
  const out = sets.map(pick); // at least one from each set
  while (out.length < length) out.push(pick(all));
  for (let i = out.length - 1; i > 0; i--) { // shuffle
    let j: number;
    do { j = randomBytes(1)[0]; } while (j >= 256 - (256 % (i + 1)));
    j %= i + 1;
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join("");
}

// ---------- Opening a PDF the bank locked ----------
// Not Kozu's own encryption: this only opens a statement with the password its owner gives, as any PDF reader does
// (ISO 32000, standard security handler, revisions 2 to 6). MD5 and RC4 are what the format uses; nothing Kozu stores
// is ever protected with them.
export type PdfLock = { r: number; v: number; o: Uint8Array; u: Uint8Array; oe?: Uint8Array; ue?: Uint8Array; p: number; bytes: number; id: Uint8Array; meta: boolean };
export type PdfCipher = "rc4" | "aes128" | "aes256" | "none";
const PDF_PAD = Uint8Array.from("28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a".match(/../g)!.map((h) => parseInt(h, 16)));
const cat = (...a: Uint8Array[]) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { out.set(x, i); i += x.length; } return out; };
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
function rc4(key: Uint8Array, data: Uint8Array) {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) s[i] = i;
  for (let i = 0, j = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; const x = s[i]; s[i] = s[j]; s[j] = x; }
  const out = new Uint8Array(data.length);
  for (let n = 0, i = 0, j = 0; n < data.length; n++) { i = (i + 1) & 255; j = (j + s[i]) & 255; const x = s[i]; s[i] = s[j]; s[j] = x; out[n] = data[n] ^ s[(s[i] + s[j]) & 255]; }
  return out;
}
const rc4Steps = (key: Uint8Array, data: Uint8Array, order: number[]) => order.reduce((d, n) => rc4(key.map((b) => b ^ n), d), data);
const UP = Array.from({ length: 20 }, (_, i) => i), DOWN = [...UP].reverse();
const plainCbc = (key: Uint8Array, iv: Uint8Array) => cbc(key, iv, { disablePadding: true });

type PdfHashFn = (pw: Uint8Array, salt: Uint8Array, user: Uint8Array) => Uint8Array;
let nativePdfHash: PdfHashFn | null = null, latePdfHash: (() => PdfHashFn | null) | null = null;
/** Looked for at the first such PDF, not when Kozu starts. */
export const offerNativePdfHash = (find: () => PdfHashFn | null) => { latePdfHash = find; };
/** The phone's own ciphers do this many times faster. Used only after it gives the same answer as the one below. */
export function setNativePdfHash(fn: PdfHashFn | null) {
  nativePdfHash = null;
  if (!fn) return;
  const a = new Uint8Array(8).fill(65), b = new Uint8Array(48).fill(7);
  try { if (same(new Uint8Array(fn(a, a, b)), pdfHash(6, a, a, b))) nativePdfHash = fn; } catch {}
}
/** Revision 6 hash (revision 5 is a single SHA-256). */
function pdfHash(r: number, pw: Uint8Array, salt: Uint8Array, user: Uint8Array): Uint8Array {
  if (r >= 6 && nativePdfHash) return new Uint8Array(nativePdfHash(pw, salt, user));
  let k = sha256(cat(pw, salt, user));
  if (r < 6) return k;
  for (let i = 0, last = 0; i < 64 || last > i - 32; i++) {
    const one = cat(pw, k, user), many = new Uint8Array(one.length * 64);
    for (let n = 0; n < 64; n++) many.set(one, n * one.length);
    const e = plainCbc(k.subarray(0, 16), k.subarray(16, 32)).encrypt(many);
    const mod = e.subarray(0, 16).reduce((s, b) => s + b, 0) % 3;
    k = (mod === 0 ? sha256 : mod === 1 ? sha384 : sha512)(e);
    last = e[e.length - 1];
  }
  return k.slice(0, 32);
}

/** The file key when this password (the reader's or the owner's) opens the PDF, else null. "" is a PDF without one. */
export function pdfKey(l: PdfLock, password: string): Uint8Array | null {
  if (l.r >= 6 && latePdfHash) { const f = latePdfHash; latePdfHash = null; setNativePdfHash(f()); }
  if (l.v >= 5) {
    const pw = enc.encode(password.normalize("NFKC")).subarray(0, 127), none = new Uint8Array(0), iv = new Uint8Array(16);
    const u = l.u.subarray(0, 48);
    for (const [rec, wrapped, user] of [[u, l.ue, none], [l.o.subarray(0, 48), l.oe, u]] as const) {
      if (rec.length < 48 || !wrapped || wrapped.length < 32) continue;
      if (same(pdfHash(l.r, pw, rec.subarray(32, 40), user), rec.subarray(0, 32))) return plainCbc(pdfHash(l.r, pw, rec.subarray(40, 48), user), iv).decrypt(wrapped.subarray(0, 32));
    }
    return null;
  }
  const n = l.r === 2 ? 5 : l.bytes;
  const padded = (pw: Uint8Array) => cat(pw.subarray(0, 32), PDF_PAD).subarray(0, 32);
  const perms = new Uint8Array([l.p & 255, (l.p >> 8) & 255, (l.p >> 16) & 255, (l.p >> 24) & 255]);
  const asUser = (pw: Uint8Array) => {
    let k = md5(cat(padded(pw), l.o.subarray(0, 32), perms, l.id, l.r >= 4 && !l.meta ? new Uint8Array([255, 255, 255, 255]) : new Uint8Array(0)));
    if (l.r >= 3) for (let i = 0; i < 50; i++) k = md5(k.subarray(0, n));
    k = k.slice(0, n);
    const check = l.r === 2 ? rc4(k, PDF_PAD) : rc4Steps(k, md5(cat(PDF_PAD, l.id)), UP);
    return same(check.subarray(0, l.r === 2 ? 32 : 16), l.u.subarray(0, l.r === 2 ? 32 : 16)) ? k : null;
  };
  const pw = Uint8Array.from(password, (c) => c.charCodeAt(0) & 255);
  const hit = asUser(pw);
  if (hit) return hit;
  let k = md5(padded(pw));
  if (l.r >= 3) for (let i = 0; i < 50; i++) k = md5(k);
  k = k.slice(0, n);
  return asUser(l.r === 2 ? rc4(k, l.o.subarray(0, 32)) : rc4Steps(k, l.o.subarray(0, 32), DOWN));
}

/** One string or stream of the PDF, opened with the file key. */
export function pdfOpen(key: Uint8Array, how: PdfCipher, num: number, gen: number, data: Uint8Array): Uint8Array {
  if (how === "none") return data;
  let k = key;
  if (how !== "aes256") {
    const salt = how === "aes128" ? [0x73, 0x41, 0x6c, 0x54] : [];
    k = md5(cat(key, new Uint8Array([num & 255, (num >> 8) & 255, (num >> 16) & 255, gen & 255, (gen >> 8) & 255, ...salt]))).slice(0, Math.min(key.length + 5, 16));
  }
  if (how === "rc4") return rc4(k, data);
  const size = (data.length - 16) & ~15;
  if (size <= 0) return new Uint8Array(0);
  const out = plainCbc(k, data.subarray(0, 16)).decrypt(data.slice(16, 16 + size));
  const pad = out[out.length - 1];
  return pad >= 1 && pad <= 16 ? out.subarray(0, out.length - pad) : out;
}
