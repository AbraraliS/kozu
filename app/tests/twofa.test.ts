import { describe, expect, it, vi } from "vitest";

// Several Argon2 runs in pure JS per test (phones use the native one).
vi.setConfig({ testTimeout: 30_000 });
import * as C from "../src/lib/crypto";
import { memoryStore } from "../src/lib/store";
import { setStore, useVault, getStore, keyInfo, setDeviceSecret, serverForm, getVaultKey, CODE_EVERY_MS } from "../src/lib/vault";

const PW = "a long test password";
let chip: Uint8Array | null = null;
setDeviceSecret(async (create) => { if (!chip && create) chip = C.randomBytes(32); return chip ? chip.slice() : null; });

async function fresh() {
  chip = null;
  setStore(memoryStore());
  await useVault.getState().init();
  await useVault.getState().createVault(PW);
}

describe("phone-bound password key", () => {
  it("the phone keeps only a wrapping that needs its chip; the server gets the password-only one", async () => {
    await fresh();
    const info = (await keyInfo())!;
    expect(info.password.bound).toBe(true);
    const key = getVaultKey()!;
    const server = serverForm(key, info);
    expect(server.password.bound).toBeUndefined();
    expect(server.portable).toBeUndefined();
    expect(C.keyinfoOk(key, server)).toBe(true);
    // The server copy opens with the password alone (a new phone); the phone copy does not.
    expect(await C.unwrapWithPassword(server.password, PW)).toEqual(key);
    await expect(C.unwrapWithPassword(info.password, PW)).rejects.toMatchObject({ code: "device" });
    await expect(C.unwrapWithPassword(info.password, PW, undefined, C.randomBytes(32))).rejects.toMatchObject({ code: "wrong_password" });
    useVault.getState().lock();
    await useVault.getState().unlockPassword(PW);
    expect(useVault.getState().status).toBe("open");
  });

  it("a vault from before binding is bound on the next unlock, and the server copy stays the same", async () => {
    await fresh();
    const key = getVaultKey()!;
    const info = (await keyInfo())!;
    const server = serverForm(key, info);
    await getStore().setMeta("keyinfo", { ...server }); // as an older Kozu kept it
    useVault.getState().lock();
    await useVault.getState().unlockPassword(PW);
    const after = (await keyInfo())!;
    expect(after.password.bound).toBe(true);
    expect(JSON.stringify(serverForm(getVaultKey()!, after).password)).toBe(JSON.stringify(server.password));
  });
});

describe("two-step login", () => {
  it("asks the code on a password unlock when it is due, not on every unlock", async () => {
    await fresh();
    const secret = C.newTotpSecret();
    await expect(useVault.getState().enable2fa(secret, "000000")).rejects.toMatchObject({ code: "bad_code" });
    await useVault.getState().enable2fa(secret, C.totp(secret).code);
    useVault.getState().lock();
    await useVault.getState().unlockPassword(PW);
    expect(useVault.getState().status).toBe("open"); // a code was just given
    useVault.getState().lock();
    await getStore().setMeta("code-at", Date.now() - CODE_EVERY_MS - 1000);
    await useVault.getState().unlockPassword(PW);
    expect(useVault.getState().status).toBe("code");
    await expect(useVault.getState().unlockCode("123456")).rejects.toMatchObject({ code: "bad_code" });
    await useVault.getState().unlockCode(C.totp(secret).code);
    expect(useVault.getState().status).toBe("open");
  });

  it("password change and new recovery key need the code; the recovery key turns 2FA off", async () => {
    await fresh();
    const secret = C.newTotpSecret();
    await useVault.getState().enable2fa(secret, C.totp(secret).code);
    await expect(useVault.getState().changePassword(PW, "another long password")).rejects.toMatchObject({ code: "bad_code" });
    await useVault.getState().changePassword(PW, "another long password", C.totp(secret).code);
    const code = await useVault.getState().newRecoveryKey("another long password", C.totp(secret).code);
    useVault.getState().lock();
    await useVault.getState().unlockRecovery(code, PW);
    expect(useVault.getState().status).toBe("open");
    expect((await keyInfo())!.totp).toBeUndefined();
    expect(await getStore().getMeta("twofa-reset")).toBe(true);
  });

  it("codes: right one now, drift of one step, wrong ones refused", () => {
    const s = C.newTotpSecret();
    expect(s).toMatch(/^[A-Z2-7]{32}$/);
    const now = Date.now();
    expect(C.totpOk(s, C.totp(s, now).code, now)).toBe(true);
    expect(C.totpOk(s, C.totp(s, now - 30_000).code, now)).toBe(true);
    expect(C.totpOk(s, C.totp(s, now - 120_000).code, now)).toBe(false);
    expect(C.totpOk(s, "12345", now)).toBe(false);
  });
});

describe("two-step login with Kozu's own codes", () => {
  it("is never asked for on the phone that shows the codes, but the server still gets the key", async () => {
    await fresh();
    const secret = C.newTotpSecret();
    await useVault.getState().enable2fa(secret, C.totp(secret).code, true);
    const { twofaKind } = await import("../src/lib/vault");
    expect(await twofaKind()).toBe("own");
    const key = getVaultKey()!;
    const info = (await keyInfo())!;
    expect(C.decryptJson<{ secret: string }>(key, "totp", info.totp!).secret).toBe(secret);
    expect(C.keyinfoOk(key, serverForm(key, info))).toBe(true);
    await getStore().setMeta("code-at", Date.now() - CODE_EVERY_MS - 1000);
    useVault.getState().lock();
    await useVault.getState().unlockPassword(PW);
    expect(useVault.getState().status).toBe("open");
    await useVault.getState().disable2fa();
    expect(await twofaKind()).toBe("off");
  });
});
