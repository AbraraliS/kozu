// Encrypted backup file: the wrapped key info plus every record, exactly as stored (ciphertext).
// It opens only with your master password or recovery key.
import { db, getMeta, setMeta } from "./db.js";

export async function exportBackup() {
  const keyinfo = await getMeta("keyinfo");
  const records = (await db.records.toArray()).filter((r) => !r.deleted).map(({ id, updatedAt, blob }) => ({ id, updatedAt, blob }));
  const file = { app: "kosh", format: 1, exportedAt: new Date().toISOString(), keyinfo, records };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
  a.download = `kosh-backup-${new Date().toISOString().slice(0, 10)}.kosh.json`;
  a.click();
  return records.length;
}

// Restore into this device. If the device already has a different vault, refuse.
export async function importBackup(fileObj) {
  const data = JSON.parse(await fileObj.text());
  if (data.app !== "kosh" || !data.keyinfo?.password || !Array.isArray(data.records)) throw new Error("This is not a Kosh backup file.");
  const current = await getMeta("keyinfo");
  if (current && current.vaultId !== data.keyinfo.vaultId) throw new Error("This backup belongs to a different vault than the one on this device.");
  if (!current) await setMeta("keyinfo", data.keyinfo);
  let added = 0;
  await db.transaction("rw", db.records, async () => {
    for (const r of data.records) {
      const local = await db.records.get(r.id);
      if (local && local.updatedAt >= r.updatedAt) continue;
      await db.records.put({ id: r.id, updatedAt: r.updatedAt, deleted: 0, dirty: 1, blob: r.blob });
      added++;
    }
  });
  return added;
}
