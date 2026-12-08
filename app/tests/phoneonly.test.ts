import { describe, expect, it, vi } from "vitest";
import { memoryStore } from "../src/lib/store";
import { setStore, useVault, getStore, savePhoto, waitFor } from "../src/lib/vault";
import { enableSync } from "../src/lib/sync";

describe("wallet and passwords stay on the phone", () => {
  it("never sends cards, passwords or their photos to the sync server, and asks it to delete old copies", async () => {
    setStore(memoryStore());
    await useVault.getState().init();
    await useVault.getState().createVault("a long test password");
    const v = useVault.getState();
    const photo = await savePhoto("AAAA", true);
    const card = await v.put("card", { cardType: "credit", bank: "Test Bank", number: "4111111111111111", photos: [photo] } as any);
    const pending = await v.put("pending", { source: "sms", raw: "synthetic message" });
    const login = await v.put("card", { cardType: "login", site: "Example", password: "secret" } as any);
    const txn = await v.put("txn", { kind: "expense", amount: 50, date: "2026-12-05", note: "tea" } as any);
    await v.remove("card", login.id);

    const sent: any[] = [];
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      const body = init?.body ? JSON.parse(init.body) : {};
      sent.push({ url, body });
      const json = url.endsWith("/sync") ? { cursor: 0, records: [{ id: card.id, updatedAt: Date.now() + 9e9, deleted: 0, blob: "x" }], keyinfo: body.keyinfo } : { ok: true };
      return { ok: true, json: async () => json } as any;
    });
    await enableSync("https://sync.example");
    vi.unstubAllGlobals();

    const sync = sent.find((s) => s.url.endsWith("/sync"))!.body;
    const pushed = sync.push.map((r: any) => r.id);
    expect(pushed).toContain(txn.id);
    for (const id of [card.id, login.id, pending.id, photo]) expect(pushed).not.toContain(id);
    // The bin copy of the deleted login stays on the phone too.
    const bins = Object.values(useVault.getState().data.bin) as any[];
    for (const b of bins) expect(pushed).not.toContain(b.id);
    expect(sync.forget).toEqual(expect.arrayContaining([card.id, pending.id, photo]));
    // A card row coming back from an old server copy is ignored, not written over the phone's.
    expect((await getStore().get(card.id))!.blob).not.toBe("x");
    // Nothing secret in what was sent: only ciphertext.
    expect(JSON.stringify(sent)).not.toMatch(/4111|secret|Test Bank/);
  });

  it("waits longer after repeated wrong passwords", async () => {
    expect(waitFor(4)).toBe(0);
    expect(waitFor(5)).toBe(30_000);
    expect(waitFor(6)).toBe(60_000);
    expect(waitFor(40)).toBe(15 * 60_000);
    await getStore().setMeta("tries", { n: 6, until: Date.now() + 60_000 });
    useVault.getState().lock();
    await expect(useVault.getState().unlockPassword("a long test password")).rejects.toMatchObject({ code: "wait" });
    await getStore().delMeta("tries");
    await useVault.getState().unlockPassword("a long test password");
    expect(useVault.getState().status).toBe("open");
  });
});

describe("an untrusted sync server", () => {
  it("cannot swap the key info or replay an old record", async () => {
    const C = await import("../src/lib/crypto");
    const { keyInfo, getVaultKey } = await import("../src/lib/vault");
    const { parseLinkCode, linkCode, syncNow } = await import("../src/lib/sync");
    setStore(memoryStore());
    await useVault.getState().init();
    await useVault.getState().createVault("a long test password");
    const v = useVault.getState();
    const info = (await keyInfo())!;
    expect(C.keyinfoOk(getVaultKey()!, info)).toBe(true);

    const txn = await v.put("txn", { kind: "expense", amount: 50, date: "2026-12-05", note: "tea" } as any);
    const oldBlob = (await getStore().get(txn.id))!.blob;
    await v.put("txn", { ...txn, amount: 70 } as any);

    // A forged key info (another password record, a later date) and the old blob passed off as newer.
    const fake = { ...info, password: { ...info.password, salt: "AAAAAAAAAAAAAAAAAAAAAA==" }, changedAt: Date.now() + 9e9 };
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      const body = init?.body ? JSON.parse(init.body) : {};
      const json = url.endsWith("/sync") ? { cursor: 0, records: [{ id: txn.id, updatedAt: Date.now() + 9e9, deleted: 0, blob: oldBlob }], keyinfo: fake } : { ok: true, body };
      return { ok: true, json: async () => json } as any;
    });
    await getStore().setMeta("sync", { url: "https://sync.example", cursor: 0, enabled: true, lastSync: 0 });
    await syncNow();
    vi.unstubAllGlobals();
    expect((await keyInfo())!.password.salt).toBe(info.password.salt);
    expect((useVault.getState().data.txn[txn.id] as any).amount).toBe(70);

    // The link code carries a join secret made from the vault key (not the sync token), so a vault id alone
    // opens nothing on the server and a link code cannot sync or delete.
    const link = parseLinkCode((await linkCode())!)!;
    expect(link.join).toBe(C.vaultDerived(getVaultKey()!, "join"));
    expect(link.join).not.toBe(C.toB64url(C.fromB64(await (await import("../src/lib/vault")).syncTokenB64())));
    expect(parseLinkCode("kosh:https://sync.example#" + info.vaultId)!.join).toBeUndefined();
  });
});
