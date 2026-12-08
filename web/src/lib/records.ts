// What the web app keeps from the sync stream, and how it writes notes back. Pure, so it is tested.
// Same record format as the phone (app/src/lib/vault.ts): every record is AES-256-GCM under the vault key with its
// id as additional data, and carries { id, type, createdAt, updatedAt }.
import * as C from "@app/crypto";

/** The only record types the web app keeps. Cards, IDs, passwords, SMS reviews, chats and the recycle bin are
 *  never shown here (cards and SMS never reach the server at all: staysOnPhone in the app). */
export const WEB_TYPES = ["account", "txn", "note", "diary", "holding", "settings"] as const;
export type WebType = (typeof WEB_TYPES)[number];
export type Rec = { id: string; type: string; createdAt: number; updatedAt: number; [k: string]: any };
export type Row = { id: string; updatedAt: number; deleted?: number | boolean; blob?: string };

export type Data = {
  /** Decrypted records the web shows, by id. */
  recs: Map<string, Rec>;
  /** Photo rows (p_ ids) stay encrypted until a note shows them. */
  photos: Map<string, string>;
  /** updatedAt of every id seen, kept or not, so an older copy never replaces a newer one. */
  stamps: Map<string, number>;
};
export const emptyData = (): Data => ({ recs: new Map(), photos: new Map(), stamps: new Map() });

const isWebType = (t: unknown): t is WebType => typeof t === "string" && (WEB_TYPES as readonly string[]).includes(t);

/** Never kept on the web, even if an older phone once sent it. Mirrors the app's staysOnPhone and goes further. */
export function hiddenOnWeb(rec: any) {
  return !rec || !isWebType(rec.type);
}

/** Take rows from the server into the data. The server is not trusted: a row must open with the vault key under
 *  its own id, and when we already have a copy its sealed date must match the date the server claims. */
export function applyRows(data: Data, key: Uint8Array, rows: Row[]) {
  let changed = 0;
  for (const r of rows) {
    if (!r || typeof r.id !== "string" || !Number.isFinite(r.updatedAt)) continue;
    const seen = data.stamps.get(r.id);
    if (seen != null && seen >= r.updatedAt) continue;
    if (r.deleted) {
      data.stamps.set(r.id, r.updatedAt);
      if (data.recs.delete(r.id) || data.photos.delete(r.id)) changed++;
      continue;
    }
    let rec: any;
    try {
      rec = C.decryptJson(key, r.id, r.blob || "");
    } catch {
      continue;
    }
    if (rec?.id !== r.id) continue;
    if (seen != null && rec.updatedAt != null && Math.abs(Number(rec.updatedAt) - r.updatedAt) >= 1000 && !r.id.startsWith("p_")) continue;
    data.stamps.set(r.id, r.updatedAt);
    if (r.id.startsWith("p_")) {
      if (rec.type === "photo" && typeof rec.dataUrl === "string") {
        data.photos.set(r.id, r.blob!);
        changed++;
      }
      continue;
    }
    if (hiddenOnWeb(rec)) {
      data.recs.delete(r.id);
      continue;
    }
    data.recs.set(r.id, rec);
    changed++;
  }
  return changed;
}

export function ofType<T = Rec>(data: Data, type: WebType): T[] {
  const out: T[] = [];
  for (const r of data.recs.values()) if (r.type === type) out.push(r as T);
  return out;
}

export type NoteFields = { title: string; blocks: { k: string; text: string; done?: boolean }[]; labels?: string[]; color?: string; pinned?: boolean; archived?: boolean };

/** A new or edited note, stamped like the app's vault.put. */
export function noteRecord(prev: Rec | undefined, fields: NoteFields, now = Date.now()): Rec {
  return { ...(prev || {}), ...fields, type: "note", id: prev?.id || C.newId(), createdAt: prev?.createdAt || now, updatedAt: now };
}

/** A deleted note goes to the recycle bin like on the phone (30 days there). */
export function binRecord(note: Rec, now = Date.now()): Rec {
  return { of: "note", rec: note, deletedAt: now, type: "bin", id: C.newId(), createdAt: now, updatedAt: now };
}

/** The row sent to the server for a record. */
export const rowOf = (key: Uint8Array, rec: Rec): Row => ({ id: rec.id, updatedAt: rec.updatedAt, deleted: 0, blob: C.encryptJson(key, rec.id, rec) });
export const tombstone = (id: string, now = Date.now()): Row => ({ id, updatedAt: now, deleted: 1, blob: "" });

/** Photo for a note block, decrypted only when shown. */
export function photoUrl(data: Data, key: Uint8Array, id: string): string | null {
  const blob = data.photos.get(id);
  if (!blob) return null;
  try {
    const rec = C.decryptJson<{ dataUrl?: string }>(key, id, blob);
    return typeof rec.dataUrl === "string" && rec.dataUrl.startsWith("data:image/") ? rec.dataUrl : null;
  } catch {
    return null;
  }
}
