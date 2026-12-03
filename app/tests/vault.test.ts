import { beforeEach, describe, expect, it } from "vitest";
import * as C from "../src/lib/crypto";
import { memoryStore } from "../src/lib/store";
import { setStore, useVault, getStore, savePhoto, loadPhoto, syncTokenB64, keyInfo } from "../src/lib/vault";

const FAST: C.Kdf = { alg: "argon2id", m: 64, t: 1, p: 1 };

describe("crypto", () => {
  it("record round trip; id is bound", () => {
    const k = C.generateVaultKey();
    const blob = C.encryptJson(k, "a", { x: 1 });
    expect(C.decryptJson(k, "a", blob)).toEqual({ x: 1 });
    expect(() => C.decryptJson(k, "b", blob)).toThrow(/decrypted/);
    expect(() => C.decryptJson(C.generateVaultKey(), "a", blob)).toThrow();
  });
  it("password wrap and wrong password", async () => {
    const k = C.generateVaultKey();
    const rec = await C.wrapForPassword(k, "correct horse", FAST);
    expect(await C.unwrapWithPassword(rec, "correct horse")).toEqual(k);
    await expect(C.unwrapWithPassword(rec, "wrong")).rejects.toThrow("Wrong master password.");
  });
  it("recovery key round trip, typo-tolerant", () => {
    const k = C.generateVaultKey();
    const { code, record } = C.createRecovery(k);
    expect(code).toMatch(/^([0-9A-Z]{5}-){7}[0-9A-Z]{5}$/);
    expect(C.unwrapWithRecovery(record, code.toLowerCase().replace(/-/g, " "))).toEqual(k);
  });

  it("reads data made by the first (web) Kosh, and the web reads ours", async () => {
    const web = await import("../../src/lib/crypto.js");
    const raw = C.generateVaultKey();
    const webKey = await globalThis.crypto.subtle.importKey("raw", raw as Uint8Array<ArrayBuffer>, { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
    // Web -> app
    const blob = await web.encryptJson(webKey, "id-1", { hello: "kosh" });
    expect(C.decryptJson(raw, "id-1", blob)).toEqual({ hello: "kosh" });
    // App -> web
    expect(await web.decryptJson(webKey, "id-2", C.encryptJson(raw, "id-2", [1, 2]))).toEqual([1, 2]);
    // Password record from the web opens here (Argon2id params are stored in the record).
    const pw = await web.wrapForPassword(webKey, "pass phrase 1", { alg: "argon2id", m: 256, t: 1, p: 1 });
    expect(await C.unwrapWithPassword(pw, "pass phrase 1")).toEqual(raw);
    // Recovery key from the web opens here.
    const rec = await web.createRecovery(webKey);
    expect(C.unwrapWithRecovery(rec.record, rec.code)).toEqual(raw);
    // And the other way.
    const mine = await C.wrapForPassword(raw, "pass phrase 2", FAST);
    const back = await web.unwrapWithPassword(mine, "pass phrase 2", { extractable: true });
    expect(new Uint8Array(await globalThis.crypto.subtle.exportKey("raw", back))).toEqual(raw);
  });
});

describe("vault", () => {
  beforeEach(async () => {
    setStore(memoryStore());
    useVault.getState().lock();
    await useVault.getState().init();
  });

  it("create, seed, lock, unlock, nothing readable at rest", async () => {
    const v = useVault.getState();
    expect(v.status).toBe("new");
    // Fast KDF for tests: create with the real path, then check the stored KDF is the phone default.
    const code = await v.createVault("my long password");
    expect(useVault.getState().status).toBe("open");
    expect(code).toHaveLength(47);
    const accounts = Object.values(useVault.getState().data.account);
    expect(accounts.map((a) => a.name).sort()).toEqual(["Bank", "Cash", "UPI"]);
    expect((await keyInfo())!.password.kdf).toEqual(C.ARGON2_PHONE);

    await useVault.getState().put("card", { name: "Aadhaar", number: "1234 5678 9012" });
    const rows = await getStore().all();
    const dump = JSON.stringify(rows) + JSON.stringify(await keyInfo());
    expect(dump).not.toMatch(/Aadhaar|1234 5678|Cash|my long password/);

    useVault.getState().lock();
    expect(useVault.getState().status).toBe("locked");
    expect(Object.keys(useVault.getState().data.card)).toHaveLength(0);
    await expect(useVault.getState().unlockPassword("nope")).rejects.toThrow();
    await useVault.getState().unlockPassword("my long password");
    expect(Object.values(useVault.getState().data.card)[0].name).toBe("Aadhaar");

    // Recovery: sets a new password.
    useVault.getState().lock();
    await useVault.getState().unlockRecovery(code, "brand new password");
    useVault.getState().lock();
    await useVault.getState().unlockPassword("brand new password");
    expect(useVault.getState().status).toBe("open");
  }, 60_000);

  it("photos, deletes, sync token, change password", async () => {
    await useVault.getState().createVault("pw pw pw pw pw");
    const id = await savePhoto("QUJD");
    expect(id.startsWith("p_")).toBe(true);
    expect(await loadPhoto(id)).toBe("data:image/jpeg;base64,QUJD");
    const n = await useVault.getState().put("note", { title: "x" });
    await useVault.getState().remove("note", n.id);
    expect(useVault.getState().data.note[n.id]).toBeUndefined();
    expect((await getStore().get(n.id))!.deleted).toBe(1);
    expect(C.fromB64(await syncTokenB64())).toHaveLength(32);
    await useVault.getState().changePassword("pw pw pw pw pw", "second password");
    useVault.getState().lock();
    await useVault.getState().unlockPassword("second password");
    expect(useVault.getState().status).toBe("open");
  }, 60_000);
});
