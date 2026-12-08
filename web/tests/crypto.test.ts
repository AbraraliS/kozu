// The web app must open exactly what the phone writes. It imports the phone's own crypto (app/src/lib/crypto.ts);
// these tests prove that against the same fixture the app's tests use, and through the web's link path.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as C from "@app/crypto";
import { openKeyinfo } from "../src/lib/unlock";
import type { KeyInfo } from "../src/lib/api";

const fx = JSON.parse(readFileSync(new URL("../../app/tests/fixtures/web-k1.json", import.meta.url), "utf8"));
const fxKey = C.fromB64(fx.keyB64);

describe("app fixture (k1 format)", () => {
  it("decrypts the fixture record", () => {
    expect(C.decryptJson(fxKey, fx.record.id, fx.record.blob)).toEqual(fx.record.value);
  });
  it("refuses the record under another id", () => {
    expect(() => C.decryptJson(fxKey, "22222222-2222-4222-8222-222222222222", fx.record.blob)).toThrow();
  });
  it("opens the password wrapping with Argon2id", async () => {
    const key = await C.unwrapWithPassword(fx.password.record, fx.password.password);
    expect(C.toB64(key)).toBe(fx.keyB64);
    await expect(C.unwrapWithPassword(fx.password.record, "wrong")).rejects.toMatchObject({ code: "wrong_password" });
  });
  it("opens the recovery wrapping", () => {
    expect(C.toB64(C.unwrapWithRecovery(fx.recovery.record, fx.recovery.code))).toBe(fx.keyB64);
  });
  it("uses the phone's 64 MiB Argon2id setting for new vaults", () => {
    expect(C.ARGON2_STRONG).toEqual({ alg: "argon2id", m: 65536, t: 3, p: 4 });
  });
});

// A synthetic vault made the way the phone makes one (vault.ts createVault + serverForm), with a light KDF so the
// test is quick. The web links it like a new phone would.
async function makeVault(password: string) {
  const key = C.generateVaultKey();
  const token = C.toB64(C.randomBytes(32));
  const info: KeyInfo = {
    v: 1,
    vaultId: C.newId(),
    password: await C.wrapForPassword(key, password, { alg: "argon2id", m: 256, t: 1, p: 1 }),
    recovery: C.createRecovery(key).record,
    syncToken: C.encryptJson(key, "sync-token", token),
    createdAt: 1,
    changedAt: 2,
  };
  info.mac = C.keyinfoMac(key, info);
  return { key, token, info };
}
const direct = (record: any, password: string) => C.unwrapWithPassword(record, password);

describe("linking like a new phone", () => {
  it("derives the same vault key and sync token", async () => {
    const v = await makeVault("synthetic pass 1");
    const l = await openKeyinfo("https://sync.example", v.info, "synthetic pass 1", undefined, v.info.vaultId, direct);
    expect(C.toB64(l.key)).toBe(C.toB64(v.key));
    expect(l.token).toBe(v.token);
    expect(l.vaultId).toBe(v.info.vaultId);
  });
  it("refuses a wrong password", async () => {
    const v = await makeVault("synthetic pass 1");
    await expect(openKeyinfo("https://x", v.info, "nope", undefined, v.info.vaultId, direct)).rejects.toThrow(/Wrong master password/);
  });
  it("refuses key info whose seal does not match (a server swapping keys)", async () => {
    const v = await makeVault("synthetic pass 1");
    const bad = { ...v.info, changedAt: 99 };
    await expect(openKeyinfo("https://x", bad, "synthetic pass 1", undefined, v.info.vaultId, direct)).rejects.toThrow(/not sealed/);
  });
  it("refuses key info for another vault id", async () => {
    const v = await makeVault("synthetic pass 1");
    await expect(openKeyinfo("https://x", v.info, "synthetic pass 1", undefined, C.newId(), direct)).rejects.toThrow(/No vault/);
  });
  it("refuses a phone-bound wrapping", async () => {
    const v = await makeVault("synthetic pass 1");
    await expect(openKeyinfo("https://x", { ...v.info, password: { ...v.info.password, bound: true } }, "synthetic pass 1", undefined, v.info.vaultId, direct)).rejects.toThrow(/tied to the phone/);
  });
});
