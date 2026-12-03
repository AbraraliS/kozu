// The open vault: keys, decrypted records in memory and every change that is saved.
// The vault key lives only in this module's closure while unlocked; locking drops it.
import { create } from "zustand";
import { db, getMeta, setMeta, delMeta, isPhotoId } from "./db.js";
import * as C from "./crypto.js";

let vaultKey = null; // CryptoKey (non-extractable) while unlocked
const photoCache = new Map();

export const TYPES = ["account", "txn", "card", "note", "settings", "category"];

const emptyData = () => Object.fromEntries(TYPES.map((t) => [t, {}]));

export const useVault = create((set, get) => ({
  status: "loading", // loading | new | locked | open
  data: emptyData(),
  version: 0,
  async init() {
    const info = await getMeta("keyinfo");
    set({ status: info ? "locked" : "new" });
  },

  // First run: make the vault key, wrap it with the password and a recovery key.
  async createVault(password) {
    const key = await C.generateVaultKey();
    const pw = await C.wrapForPassword(key, password);
    const { code, record: recovery } = await C.createRecovery(key);
    const working = await C.toWorkingKey(key);
    const token = C.randomBytes(32);
    const info = {
      v: 1,
      vaultId: C.newId(),
      password: pw,
      recovery,
      syncToken: await C.encryptJson(working, "sync-token", C.toB64(token)),
      createdAt: Date.now(),
    };
    await setMeta("keyinfo", info);
    await openWith(working, set);
    await seedDefaults();
    set({ recoveryToShow: code });
    return code;
  },

  async unlockPassword(password) {
    const info = await getMeta("keyinfo");
    const key = await C.unwrapWithPassword(info.password, password);
    await openWith(key, set);
  },
  async unlockRecovery(code, newPassword) {
    const info = await getMeta("keyinfo");
    const ext = await C.unwrapWithRecovery(info.recovery, code, { extractable: true });
    info.password = await C.wrapForPassword(ext, newPassword);
    await setMeta("keyinfo", info);
    await delMeta("device");
    await openWith(await C.toWorkingKey(ext), set);
  },
  async unlockDevice(prfBytes) {
    const dev = await getMeta("device");
    const key = await C.unwrapForDevice(dev.record, prfBytes);
    await openWith(key, set);
  },

  // Re-wrap the key with a new password (needs the old one, so an unlocked phone is not enough).
  async changePassword(oldPassword, newPassword) {
    const info = await getMeta("keyinfo");
    const ext = await C.unwrapWithPassword(info.password, oldPassword, { extractable: true });
    info.password = await C.wrapForPassword(ext, newPassword);
    info.changedAt = Date.now();
    await setMeta("keyinfo", info);
    return info;
  },
  async newRecoveryKey(password) {
    const info = await getMeta("keyinfo");
    const ext = await C.unwrapWithPassword(info.password, password, { extractable: true });
    const { code, record } = await C.createRecovery(ext);
    info.recovery = record;
    info.changedAt = Date.now();
    await setMeta("keyinfo", info);
    return code;
  },
  // Wrap the key for this device's passkey (fingerprint / face / screen lock).
  async enableDevice(password, credentialId, prfSalt, prfBytes) {
    const info = await getMeta("keyinfo");
    const ext = await C.unwrapWithPassword(info.password, password, { extractable: true });
    await setMeta("device", { credentialId, prfSalt, record: await C.wrapForDevice(ext, prfBytes) });
  },

  lock() {
    vaultKey = null;
    photoCache.clear();
    set({ status: "locked", data: emptyData() });
  },

  async put(type, value) {
    if (!vaultKey) throw new Error("Vault is locked");
    const now = Date.now();
    const rec = { ...value, type, id: value.id || C.newId(), createdAt: value.createdAt || now, updatedAt: now };
    const blob = await C.encryptJson(vaultKey, rec.id, rec);
    await db.records.put({ id: rec.id, updatedAt: now, deleted: 0, dirty: 1, blob });
    set((s) => ({ data: { ...s.data, [type]: { ...s.data[type], [rec.id]: rec } }, version: s.version + 1 }));
    changed();
    return rec;
  },
  async remove(type, id) {
    await db.records.put({ id, updatedAt: Date.now(), deleted: 1, dirty: 1, blob: "" });
    set((s) => {
      const next = { ...s.data[type] };
      delete next[id];
      return { data: { ...s.data, [type]: next }, version: s.version + 1 };
    });
    changed();
  },

  // Re-read everything from IndexedDB (after a sync pulled changes).
  async reload() {
    if (!vaultKey) return;
    set({ data: await decryptAll(vaultKey), version: get().version + 1 });
  },
}));

async function openWith(key, set) {
  vaultKey = key;
  const data = await decryptAll(key);
  set({ status: "open", data });
}

async function decryptAll(key) {
  const data = emptyData();
  const rows = await db.records.toArray();
  for (const row of rows) {
    if (row.deleted || isPhotoId(row.id)) continue;
    try {
      const rec = await C.decryptJson(key, row.id, row.blob);
      if (data[rec.type]) data[rec.type][rec.id] = rec;
    } catch (err) {
      console.warn("Skipped a record that did not decrypt", row.id, err);
    }
  }
  return data;
}

// ---------- Photos (card fronts/backs, note images) ----------
export async function savePhoto(dataUrl) {
  if (!vaultKey) throw new Error("Vault is locked");
  const id = "p_" + C.newId();
  const now = Date.now();
  const blob = await C.encryptJson(vaultKey, id, { type: "photo", id, dataUrl });
  await db.records.put({ id, updatedAt: now, deleted: 0, dirty: 1, blob });
  photoCache.set(id, dataUrl);
  changed();
  return id;
}
export async function loadPhoto(id) {
  if (!id || !vaultKey) return null;
  if (photoCache.has(id)) return photoCache.get(id);
  const row = await db.records.get(id);
  if (!row || row.deleted) return null;
  const { dataUrl } = await C.decryptJson(vaultKey, id, row.blob);
  photoCache.set(id, dataUrl);
  return dataUrl;
}
export async function deletePhoto(id) {
  if (!id) return;
  photoCache.delete(id);
  await db.records.put({ id, updatedAt: Date.now(), deleted: 1, dirty: 1, blob: "" });
  changed();
}

// ---------- Helpers for sync and backup ----------
export const getVaultKey = () => vaultKey;
export async function syncToken() {
  const info = await getMeta("keyinfo");
  return C.decryptJson(vaultKey, "sync-token", info.syncToken);
}

const listeners = new Set();
export const onChange = (fn) => (listeners.add(fn), () => listeners.delete(fn));
function changed() {
  for (const fn of listeners) fn();
}

// Sensible starting accounts so the money screens are not empty.
async function seedDefaults() {
  const put = useVault.getState().put;
  await put("account", { name: "Cash in hand", kind: "cash", group: "Personal", opening: 0, color: "#34d399" });
  await put("account", { name: "Main bank", kind: "bank", group: "Personal", opening: 0, color: "#60a5fa" });
  await put("account", { name: "UPI wallet", kind: "wallet", group: "Personal", opening: 0, color: "#a78bfa" });
}

// Is this device set up for fingerprint unlock?
export const deviceUnlock = () => getMeta("device");
export const disableDevice = () => delMeta("device");
