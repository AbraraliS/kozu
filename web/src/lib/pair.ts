// Link this browser from the phone: the browser shows a QR with a one-time slot id and a fresh key; the phone
// scans it and puts the vault bundle in the slot, sealed with that key (the key never reaches the server). The
// browser takes the bundle once. Nothing to type: no link code, no password, no authenticator.
import * as C from "@app/crypto";
import { ApiError, HERE, pairSlot, pairTake } from "./api";
import type { Linked } from "./unlock";

const sha256b64 = async (t: string) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))));

export type Pairing = { id: string; key: Uint8Array; claim: string; text: string; expiresAt: number };

/** The QR text the phone reads: kozu-pair:<this server>#<slot id>.<key>. */
export const pairText = (origin: string, id: string, key: Uint8Array) => `kozu-pair:${origin}#${id}.${C.toB64url(key)}`;

export async function startPairing(): Promise<Pairing> {
  const id = C.toB64url(C.randomBytes(16));
  const key = C.randomBytes(32);
  // The claim secret stays in this tab: only it can collect the phone's bundle (not someone who saw the QR).
  const claim = C.toB64url(C.randomBytes(32));
  const r = await pairSlot(id, await sha256b64(claim));
  return { id, key, claim, text: pairText(HERE, id, key), expiresAt: r.expiresAt };
}

/** Opens the phone's sealed bundle. */
export function openBundle(p: Pick<Pairing, "id" | "key">, blob: string): Linked {
  const b = C.decryptJson<{ vaultId: string; token: string; key: string }>(p.key, `pair/${p.id}`, blob);
  if (!/^[0-9a-f-]{36}$/i.test(b?.vaultId || "") || !b.token || !b.key) throw new Error("The phone sent something Kozu cannot read.");
  return { url: HERE, vaultId: b.vaultId, token: b.token, key: C.fromB64(b.key), info: undefined as any };
}

/** Waits for the phone (checks every 1.5 s) until the slot expires or stop() is called. */
export function waitForPhone(p: Pairing, onLinked: (l: Linked) => void, onError: (msg: string) => void) {
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    try {
      const r = await pairTake(p.id, p.claim);
      if (stopped) return;
      if (r.blob) { stopped = true; return onLinked(openBundle(p, r.blob)); }
    } catch (e: any) {
      if (stopped) return;
      if (e instanceof ApiError && e.status === 410) { stopped = true; return onError("expired"); }
      // Network blips: keep waiting.
    }
    if (Date.now() > p.expiresAt) { stopped = true; return onError("expired"); }
    setTimeout(tick, 1500);
  };
  setTimeout(tick, 1500);
  return () => { stopped = true; };
}
