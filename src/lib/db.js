// Local storage on the device (IndexedDB through Dexie). Every record is stored encrypted; only the
// id, the last change time and the delete/dirty flags are readable. Photo records use ids that
// start with "p_" so they can be decrypted on demand instead of at unlock.
import Dexie from "dexie";

export const db = new Dexie("kosh");
db.version(1).stores({
  records: "id, updatedAt, dirty",
  meta: "key",
});

export async function getMeta(key) {
  return (await db.meta.get(key))?.value ?? null;
}
export async function setMeta(key, value) {
  await db.meta.put({ key, value });
}
export async function delMeta(key) {
  await db.meta.delete(key);
}

export const isPhotoId = (id) => String(id).startsWith("p_");
