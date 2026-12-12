// Link this browser like a new phone: link code -> wrapped key info from the server -> password (Argon2id in a
// Web Worker) -> vault key, all in this tab. The password and keys never leave the browser.
import * as C from "@app/crypto";
import { getKeyinfo, type KeyInfo } from "./api";
import { parseLinkCode } from "./link";

export type Linked = { url: string; vaultId: string; key: Uint8Array; token: string; info: KeyInfo };

function unwrapInWorker(record: KeyInfo["password"], password: string, onProgress?: (p: number) => void) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const w = new Worker(new URL("./argon.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e) => {
      if (e.data.progress != null) return onProgress?.(e.data.progress);
      w.terminate();
      if (e.data.key) resolve(new Uint8Array(e.data.key));
      else reject(new C.VaultError(e.data.error, e.data.error === "wrong_password" ? "Wrong master password." : e.data.message));
    };
    w.onerror = () => {
      w.terminate();
      reject(new Error("This browser could not check the password."));
    };
    w.postMessage({ record, password });
  });
}

/** Argon2id of a share password, off the page. */
export function kekInWorker(password: string, salt: Uint8Array, kdf: C.Kdf, onProgress?: (p: number) => void) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const w = new Worker(new URL("./argon.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e) => {
      if (e.data.progress != null) return onProgress?.(e.data.progress);
      w.terminate();
      if (e.data.key) resolve(new Uint8Array(e.data.key));
      else reject(new Error("This browser could not check the password."));
    };
    w.onerror = () => { w.terminate(); reject(new Error("This browser could not check the password.")); };
    w.postMessage({ password, kek: { salt, kdf } });
  });
}

/** The key info and vault key after the password. Throws ApiError with needCode when 2FA asks for a code. */
export async function link(code: string, password: string, otp: string | undefined, onProgress?: (p: number) => void): Promise<Linked> {
  const parsed = parseLinkCode(code);
  if (!parsed) throw new Error("That is not a Kozu link code. On the phone: Settings › Sync › Copy link code.");
  if (!parsed.join) throw new Error("This link code is from an older Kozu. Make a new one on the phone.");
  const { keyinfo } = await getKeyinfo(parsed.url, parsed.vaultId, parsed.join, otp);
  return openKeyinfo(parsed.url, keyinfo, password, onProgress, parsed.vaultId);
}

export async function openKeyinfo(url: string, info: KeyInfo, password: string, onProgress?: (p: number) => void, vaultId = info?.vaultId, unwrap = unwrapInWorker): Promise<Linked> {
  if (!info?.password?.wrapped || info.vaultId !== vaultId) throw new Error("No vault with that id on this server.");
  if (info.password.bound) throw new Error("This vault's key is tied to the phone. Update Kozu on the phone and sync once.");
  const key = await unwrap(info.password, password, onProgress);
  // Key info from the server must carry a seal only the vault key can make (old vaults without one are taken).
  if (info.mac && !C.keyinfoOk(key, info)) {
    key.fill(0);
    throw new Error("The server sent key info that is not sealed by your vault. Not linked.");
  }
  const token = C.decryptJson<string>(key, "sync-token", info.syncToken);
  return { url, vaultId: info.vaultId, key, token, info };
}
