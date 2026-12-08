// Argon2id (64 MiB) runs here, off the page, so the screen stays smooth while the password is checked.
// Same function and bytes as the phone: unwrapWithPassword from app/src/lib/crypto.ts.
import { unwrapWithPassword, type PasswordRecord } from "@app/crypto";

const post = (msg: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

self.onmessage = async (e: MessageEvent<{ record: PasswordRecord; password: string }>) => {
  try {
    let last = 0;
    const key = await unwrapWithPassword(e.data.record, e.data.password, (p) => {
      if (p - last >= 0.02 || p === 1) {
        last = p;
        post({ progress: p });
      }
    });
    post({ key }, [key.buffer]);
  } catch (err: any) {
    post({ error: err?.code || "error", message: err?.message || "That did not open the vault." });
  }
};
