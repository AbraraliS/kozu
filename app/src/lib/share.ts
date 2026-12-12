// Encrypted share links for notes (phone and web use this same code; tested in web/tests/share2.test.ts).
import * as C from "./crypto";

export type SharedBlock = { k: string; text: string; done?: boolean };
export type SharedNote = { v: 1; title: string; blocks: SharedBlock[]; sharedAt: number };

export function shareable(note: { title?: string; blocks?: SharedBlock[] }, now = Date.now()): SharedNote {
  const blocks = (note.blocks || []).filter((b) => b && b.k !== "p").map((b) => ({ k: String(b.k), text: String(b.text ?? ""), ...(b.k === "c" ? { done: !!b.done } : {}) }));
  return { v: 1, title: String(note.title || ""), blocks, sharedAt: now };
}

// ---------- v2: same-origin links, private (password) and one-time shares ----------
// public:  /s/<id>#k=<key>  (key only in the fragment)
// private: /s/<id>          (password given separately; Argon2id on the reader's device)
// The encryption key and the claim token are separate HKDF outputs of the root (random key, or Argon2id of the
// password). The server keeps only the claim token's hash: it hands out the ciphertext to private/one-time readers
// only when they prove the root, so a private share cannot be guessed offline.
export type ShareMode = "public" | "private";
export type ShareMeta = { mode: ShareMode; burn: boolean; salt?: string; kdf?: C.Kdf; expiresAt?: number; blob?: string };
export const SHARE_KDF = C.ARGON2_PHONE;
const ctx2 = (id: string, mode: ShareMode, burn: boolean) => `share2/${id}/${mode}/${burn ? 1 : 0}`;
const encKey = (root: Uint8Array) => C.fromB64url(C.vaultDerived(root, "share-enc"));
export const claimOf = (root: Uint8Array) => C.vaultDerived(root, "share-claim");
export const claimHashOf = async (claim: string) => C.sha256B64(new TextEncoder().encode(claim));
/** A password for a private share: 128 random bits, easy to read out (no 0/O, 1/l). */
export function sharePassword() {
  const A = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = C.randomBytes(24);
  let out = "";
  for (const x of b) out += A[x % A.length]; // 24 × log2(56) ≈ 139 bits; the tiny modulo bias costs < 1 bit
  b.fill(0);
  return out.replace(/(.{6})(?=.)/g, "$1-");
}
const allowedKdf = (k: any) => k?.alg === "argon2id" && ((k.m === 32768 && k.t === 3 && k.p === 1) || (k.m === 65536 && k.t === 3 && k.p === 4));

/** `kek`: Argon2id, run where it does not freeze the page (a Worker on the web). */
export type Kek = (password: string, salt: Uint8Array, kdf: C.Kdf, onProgress?: (p: number) => void) => Promise<Uint8Array>;

export async function makeShare2(note: { title?: string; blocks?: SharedBlock[] }, o: { mode: ShareMode; burn: boolean; password?: string; kek?: Kek }, now = Date.now()) {
  const id = C.toB64url(C.randomBytes(16));
  let root: Uint8Array, key: string | undefined, password: string | undefined, salt: string | undefined, kdf: C.Kdf | undefined;
  if (o.mode === "private") {
    password = o.password || sharePassword();
    const s = C.randomBytes(16);
    salt = C.toB64url(s);
    kdf = SHARE_KDF;
    root = await (o.kek || C.passwordKek)(password, s, kdf);
  } else {
    root = C.randomBytes(32);
    key = C.toB64url(root);
  }
  const k = encKey(root);
  const blob = C.encryptJson(k, ctx2(id, o.mode, o.burn), shareable(note, now));
  const claimHash = o.mode === "private" || o.burn ? await claimHashOf(claimOf(root)) : undefined;
  k.fill(0);
  root.fill(0);
  return { id, key, password, blob, mode: o.mode, burn: o.burn, salt, kdf, claimHash };
}

/** The reader: the root from the link key or the password, then the claim token (if needed) and the key. */
export async function shareRoot(meta: ShareMeta, secret: string, kek?: Kek) {
  if (meta.mode === "private") {
    if (!meta.salt || !allowedKdf(meta.kdf)) throw new Error("This link is not from Kozu.");
    return (kek || C.passwordKek)(secret, C.fromB64url(meta.salt), meta.kdf!);
  }
  const k = C.fromB64url(secret);
  if (k.length !== 32) throw new Error("This link is not complete.");
  return k;
}
export function openShare2(id: string, meta: ShareMeta, root: Uint8Array, blob: string): SharedNote {
  const k = encKey(root);
  try {
    const n = C.decryptJson<SharedNote>(k, ctx2(id, meta.mode, meta.burn), blob);
    if (n?.v !== 1 || !Array.isArray(n.blocks)) throw new Error("format");
    return n;
  } catch {
    throw new Error("This link does not open. It may be cut short.");
  } finally {
    k.fill(0);
  }
}
export const shareLink2 = (origin: string, id: string, key?: string) => `${origin.replace(/\/$/, "")}/s/${id}${key ? `#k=${key}` : ""}`;
/** /s/<id> (+ #k=key) on this server. */
export function parseSharePath(pathname: string, hash: string) {
  const m = /^\/s\/([A-Za-z0-9_-]{22})\/?$/.exec(pathname || "");
  if (!m) return null;
  const k = /^#k=([A-Za-z0-9_-]{43})$/.exec(hash || "");
  return { id: m[1], key: k ? k[1] : undefined };
}

