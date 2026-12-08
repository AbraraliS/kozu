import { typeOf } from "../src/lib/cards";
import fx from "./fixtures/web-k1.json";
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

  it("opens data made by the first (web) Kozu (frozen fixture)", async () => {
    const raw = C.fromB64(fx.keyB64);
    expect(C.decryptJson(raw, fx.record.id, fx.record.blob)).toEqual(fx.record.value);
    expect(await C.unwrapWithPassword(fx.password.record as C.PasswordRecord, fx.password.password)).toEqual(raw);
    expect(C.unwrapWithRecovery(fx.recovery.record, fx.recovery.code)).toEqual(raw);
  });
});

describe("vault", () => {
  beforeEach(async () => {
    setStore(memoryStore());
    useVault.getState().lock();
    await useVault.getState().init();
  });

  it("preserves an edited bank category after decrypting the wallet again", async () => {
    const vault = () => useVault.getState();
    await vault().createVault("my long password");
    const bank = typeOf("account");
    const field = bank.fields.find((f) => f.options?.includes("Savings"))!;
    const item = await vault().put("card", { cardType: bank.id, [field.key]: "Savings" });
    expect(bank.face(item).tag).toBe("Savings");
    await vault().put("card", { ...item, [field.key]: "Current" });
    vault().lock();
    await vault().unlockPassword("my long password");
    const restored = vault().data.card[item.id];
    expect(restored.type).toBe("card");
    expect(bank.face(restored).tag).toBe("Current");
    expect((await getStore().all()).find((r) => r.id === item.id)?.dirty).toBe(0);
  });

  it("a note with a photo comes back whole from the bin, also after locking", async () => {
    await useVault.getState().createVault("my long password");
    const v = () => useVault.getState();
    const pid = await savePhoto("AAAA");
    const n = await v().put("note", { title: "Trip", blocks: [{ k: "p", text: pid }, { k: "t", text: "hi" }] });
    await v().remove("note", n.id);
    const [b] = Object.values(v().data.bin) as any[];
    // the app is closed and opened again before restoring
    v().lock();
    await v().unlockPassword("my long password");
    await v().restore(b.id);
    expect(v().data.note[n.id]).toMatchObject({ title: "Trip" });
    expect(await loadPhoto(pid)).toBe("data:image/jpeg;base64,AAAA");
  });

  it("a photo taken out of a note waits in the bin and goes back in its place", async () => {
    await useVault.getState().createVault("my long password");
    const v = () => useVault.getState();
    const pid = await savePhoto("AAAA");
    const n = await v().put("note", { title: "Trip", blocks: [{ k: "t", text: "a" }, { k: "t", text: "b" }] });
    await v().binPhoto(pid, "note", n.id, 1);
    const [b] = Object.values(v().data.bin) as any[];
    await v().restore(b.id);
    expect((v().data.note[n.id] as any).blocks.map((x: any) => x.k)).toEqual(["t", "p", "t"]);
    expect(await loadPhoto(pid)).toBe("data:image/jpeg;base64,AAAA");
    expect(Object.keys(v().data.bin)).toHaveLength(0);
  });

  it("deletes go to the recycle bin, restore and undo bring them back, erase wipes all", async () => {
    await useVault.getState().createVault("my long password");
    const v = () => useVault.getState();
    const card = await v().put("card", { cardType: "login", site: "Mail", password: "x1" });
    await v().remove("card", card.id);
    expect(v().data.card[card.id]).toBeUndefined();
    const [b] = Object.values(v().data.bin) as any[];
    expect(b).toMatchObject({ of: "card", rec: { site: "Mail" } });
    await v().restore(b.id);
    expect(v().data.card[card.id]).toMatchObject({ site: "Mail" });
    expect(Object.keys(v().data.bin)).toHaveLength(0);
    // Undo by putting the copy back also clears the bin copy
    await v().remove("card", card.id);
    await v().put("card", card);
    expect(Object.keys(v().data.bin)).toHaveLength(0);
    // forever skips the bin; emptying removes what is there
    await v().remove("card", card.id, { forever: true });
    expect(Object.keys(v().data.bin)).toHaveLength(0);
    const n = await v().put("note", { title: "t", blocks: [] });
    await v().remove("note", n.id);
    expect(await v().emptyBin()).toBe(1);
    expect(Object.keys(v().data.bin)).toHaveLength(0);
    await v().eraseEverything();
    expect(v().status).toBe("new");
    expect(await getStore().all()).toHaveLength(0);
    expect(await keyInfo()).toBeNull();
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
