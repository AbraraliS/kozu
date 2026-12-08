// Read-only note links. The note is encrypted in the browser with a fresh random 256-bit key; the server stores the
// ciphertext under a random id, and the key travels only in the link's #fragment, which browsers never send to
// any server. Photos are left out (they stay encrypted in the vault). Pure, so it is tested.
import * as C from "@app/crypto";

export type SharedBlock = { k: string; text: string; done?: boolean };
export type SharedNote = { v: 1; title: string; blocks: SharedBlock[]; sharedAt: number };

const aadId = (id: string) => `share/${id}`;

export function shareable(note: { title?: string; blocks?: SharedBlock[] }, now = Date.now()): SharedNote {
  const blocks = (note.blocks || []).filter((b) => b && b.k !== "p").map((b) => ({ k: String(b.k), text: String(b.text ?? ""), ...(b.k === "c" ? { done: !!b.done } : {}) }));
  return { v: 1, title: String(note.title || ""), blocks, sharedAt: now };
}

export function makeShare(note: { title?: string; blocks?: SharedBlock[] }, now = Date.now()) {
  const id = C.toB64url(C.randomBytes(16)); // 22 characters
  const keyBytes = C.randomBytes(32);
  const blob = C.encryptJson(keyBytes, aadId(id), shareable(note, now));
  const key = C.toB64url(keyBytes);
  keyBytes.fill(0);
  return { id, key, blob };
}

export function openShare(id: string, key: string, blob: string): SharedNote {
  const k = C.fromB64url(key);
  if (k.length !== 32) throw new Error("This link is not complete.");
  try {
    const n = C.decryptJson<SharedNote>(k, aadId(id), blob);
    if (n?.v !== 1 || !Array.isArray(n.blocks)) throw new Error("format");
    return n;
  } catch {
    throw new Error("This link does not open. It may be cut short.");
  } finally {
    k.fill(0);
  }
}

/** `page` is the web app's address without a fragment. Everything after # stays in the browser. */
export function shareLink(page: string, server: string, id: string, key: string) {
  return `${page.replace(/#.*$/, "")}#/s?u=${encodeURIComponent(server.replace(/\/$/, ""))}&i=${id}&k=${key}`;
}

export function parseShareHash(hash: string) {
  const m = /^#\/s\?(.*)$/.exec(hash || "");
  if (!m) return null;
  const p = new URLSearchParams(m[1]);
  const u = p.get("u") || "";
  const i = p.get("i") || "";
  const k = p.get("k") || "";
  if (!/^https:\/\/[^\s/]+/i.test(u) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(u)) return null;
  if (!/^[A-Za-z0-9_-]{22}$/.test(i) || !/^[A-Za-z0-9_-]{43}$/.test(k)) return null;
  return { server: u, id: i, key: k };
}
