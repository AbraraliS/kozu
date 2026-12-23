import * as C from "@app/crypto";
import { withRevision } from "@app/audit";
import { BINNABLE } from "@app/bin";

export const WEB_TYPES = ["account", "txn", "note", "diary", "holding", "settings", "ipo"] as const;
export type WebType = (typeof WEB_TYPES)[number];
export type Rec = { id: string; type: string; createdAt: number; updatedAt: number; [k: string]: any };
export type Row = { id: string; updatedAt: number; deleted?: number | boolean; blob?: string };
export type Data = { recs: Map<string, Rec>; photos: Map<string, string>; stamps: Map<string, number> };
export const emptyData = (): Data => ({ recs: new Map(), photos: new Map(), stamps: new Map() });
const isWebType = (t: unknown): t is WebType => (WEB_TYPES as readonly unknown[]).includes(t);

/** The only exception to WEB_TYPES is the phone's recycle-bin envelope for these public record types. */
export function isWebBin(rec: any): boolean {
  return rec?.type === "bin" && isWebType(rec.of) && (BINNABLE as readonly string[]).includes(rec.of)
    && rec.rec?.type === rec.of && typeof rec.rec.id === "string" && !hiddenOnWeb(rec.rec);
}

export function hiddenOnWeb(rec: any): boolean {
  return !rec || (rec.type === "bin" ? !isWebBin(rec) : !isWebType(rec.type))
    || "cardType" in Object(rec) || (rec.type === "txn" && rec.source === "sms" && rec.action === "pending")
    // A locked note opens with the fingerprint on the phone, which a browser cannot ask for. Own templates are a phone thing too.
    || (rec.type === "note" && (!!rec.locked || !!rec.tpl));
}

// "demats": the people applied from carry a PAN, UPI ID and account numbers in settings. The web never needs the list.
const secretField = /password|passwd|passphrase|passcode|autofill|card(number|holder|type|bin|fields|details|data|order|digits|no$|pin|expiry|expiration|ids?$|name)|(?:^|bank|credit|debit|visa|master)cards?$|aadhaar|aadhar|passport|licen[cs]e(number|no)|cvv|cvc|totp|(^pin(code|number)?$)|^last4$|^secret$|^otp$|^pan$|idnumber|documentnumber|logins?data|walletitems|securitycode|recoverycodes?|^demats$/i;
function scrub(value: any): any {
  if (!value || typeof value !== "object") return value;
  if (hiddenOnWeb(value) && (value.type === "card" || value.type === "pending" || value.type === "bin" || "cardType" in value)) return undefined;
  if (Array.isArray(value)) return value.map(scrub).filter((item) => item !== undefined);
  return Object.fromEntries(Object.entries(value).filter(([name]) => !secretField.test(name.replace(/[^a-z0-9]/gi, "")))
    .flatMap(([name, item]) => {
      const safe = scrub(item);
      return safe === undefined ? [] : [[name, safe]];
    }));
}

function safeRecord(rec: Rec): Rec {
  // Account metadata has historically included the last four digits of a linked wallet item.
  if (isWebBin(rec)) {
    const { id, type, createdAt, updatedAt, of, deletedAt } = rec;
    return { id, type, createdAt, updatedAt, of, deletedAt, rec: scrub(rec.rec) };
  }
  return scrub(rec);
}

// Fields the web hides (scrub) still belong to the phone: a bank page's last4, autofill settings and so on. They are
// kept here, in memory only and never shown, and put back when the web saves that record, so a web edit never
// erases phone data. A field the web itself changed wins.
const kept = new Map<string, { raw: Rec; seen: Record<string, string> }>();
export const forgetKept = () => kept.clear();
function keep(raw: Rec, safe: Rec) {
  const seen: Record<string, string> = {};
  for (const k of Object.keys(safe)) seen[k] = JSON.stringify(safe[k]);
  if (Object.keys(raw).some((k) => !(k in safe) || JSON.stringify(raw[k]) !== seen[k])) kept.set(raw.id, { raw, seen });
  else kept.delete(raw.id);
}
/** The record to encrypt: the web's version plus the phone fields it hid. */
export function withKept(safe: Rec): Rec {
  const k = kept.get(safe.id);
  if (!k || k.raw.type !== safe.type) return safe;
  const out: Rec = { ...safe };
  for (const [name, value] of Object.entries(k.raw)) {
    if (!(name in safe)) { if (!(name in k.seen)) out[name] = value; }
    else if (JSON.stringify(safe[name]) === k.seen[name] && k.seen[name] !== JSON.stringify(value)) out[name] = value;
  }
  return out;
}

export function applyRows(data: Data, key: Uint8Array, rows: Row[]) {
  let changed = 0;
  for (const row of rows) {
    if (!row || typeof row.id !== "string" || !Number.isFinite(row.updatedAt)) continue;
    const seen = data.stamps.get(row.id);
    if (seen != null && seen >= row.updatedAt) continue;
    if (row.deleted) {
      data.stamps.set(row.id, row.updatedAt);
      if (data.recs.delete(row.id) || data.photos.delete(row.id)) changed++;
      continue;
    }
    // Photo rows use a separate protocol namespace. Keep only ciphertext and open only notes' photo references.
    if (row.id.startsWith("p_")) {
      if (typeof row.blob === "string") {
        data.stamps.set(row.id, row.updatedAt);
        data.photos.set(row.id, row.blob);
        changed++;
      }
      continue;
    }
    let rec: Rec;
    try { rec = C.decryptJson(key, row.id, row.blob || ""); }
    catch { continue; }
    if (rec?.id !== row.id || rec.updatedAt !== row.updatedAt) continue;
    data.stamps.set(row.id, row.updatedAt);
    if (hiddenOnWeb(rec)) {
      if (data.recs.delete(row.id)) changed++;
    } else {
      const safe = safeRecord(rec);
      keep(rec, safe);
      data.recs.set(row.id, safe);
      changed++;
    }
  }
  return changed;
}

export function ofType<T = Rec>(data: Data, type: WebType): T[] {
  return [...data.recs.values()].filter((rec) => rec.type === type && !hiddenOnWeb(rec)) as T[];
}

export type NoteFields = { title: string; blocks: { k: string; text: string; done?: boolean }[]; folder?: string; labels?: string[]; color?: string; pinned?: boolean; archived?: boolean };
export const SETTINGS_ID = "00000000-0000-4000-8000-000000000001";

export function recordOf(type: WebType, prev: Rec | undefined, fields: object, now = Date.now()): Rec {
  if (!isWebType(type) || (prev && (prev.type !== type || hiddenOnWeb(prev))) || ("type" in fields && fields.type !== type)) {
    throw new Error("This record cannot be saved on the web.");
  }
  const updatedAt = Math.max(now, (prev?.updatedAt ?? -1) + 1);
  const rec = { ...prev, ...fields, type, id: prev?.id ?? (type === "settings" ? SETTINGS_ID : C.newId()),
    createdAt: prev?.createdAt ?? updatedAt, updatedAt };
  if (hiddenOnWeb(rec)) throw new Error("This record cannot be saved on the web.");
  const clean = safeRecord(rec);
  if (prev && type === "txn") clean.rev = withRevision(safeRecord(prev), clean, updatedAt);
  return clean;
}

export const noteRecord = (prev: Rec | undefined, fields: NoteFields, now = Date.now()) => recordOf("note", prev, fields, now);

export function binRecord(rec: Rec, now = Date.now()): Rec {
  const bin = { of: rec.type, rec, deletedAt: now, type: "bin", id: C.newId(), createdAt: now, updatedAt: now };
  if (!isWebBin(bin)) throw new Error("This record cannot be deleted on the web.");
  return safeRecord(bin);
}

export function rowOf(key: Uint8Array, rec: Rec): Row {
  if (hiddenOnWeb(rec)) throw new Error("This record cannot be synced from the web.");
  return { id: rec.id, updatedAt: rec.updatedAt, deleted: 0, blob: C.encryptJson(key, rec.id, withKept(safeRecord(rec))) };
}

export const tombstone = (id: string, now = Date.now()): Row => ({ id, updatedAt: now, deleted: 1, blob: "" });

export function photoUrl(data: Data, key: Uint8Array, id: string): string | null {
  const blob = data.photos.get(id);
  if (!blob || ![...ofType(data, "note"), ...ofType(data, "diary")].some((rec) =>
    (rec as any).cover === id || (rec as any).style?.photo === id || (Array.isArray(rec.blocks) && rec.blocks.some((block: any) => (block?.k === "p" ? block.text : block?.au) === id)))
    && !ofType(data, "settings").some((rec) => (rec as any).noteStyle?.photo === id)) return null;
  try {
    const rec = C.decryptJson<{ id: string; type: string; dataUrl?: string }>(key, id, blob);
    return rec.id === id && rec.type === "photo" && typeof rec.dataUrl === "string" && /^data:(image|audio)\//.test(rec.dataUrl) ? rec.dataUrl : null;
  } catch {
    return null;
  }
}

export function shareContent(note: Rec) {
  if (note?.type !== "note" || hiddenOnWeb(note)) throw new Error("Only notes can be shared.");
  return { title: typeof note.title === "string" ? note.title : "", blocks: Array.isArray(note.blocks)
    ? safeRecord(note).blocks.filter((block: any) => typeof block?.k === "string" && typeof block.text === "string") : [] };
}

/** A picture to sync: the same record the phone makes, with the pen strokes beside the finished image. */
export function pictureRow(data: Data, key: Uint8Array, id: string | undefined, dataUrl: string, ink: unknown, now = Date.now()): Row & { blob: string } {
  if (!dataUrl.startsWith("data:image/")) throw new Error("This is not a picture.");
  const pid = id || `p_${C.newId()}`;
  return { id: pid, updatedAt: Math.max(now, (data.stamps.get(pid) ?? 0) + 1), deleted: 0, blob: C.encryptJson(key, pid, { type: "photo", id: pid, dataUrl, ink }) };
}
/** The pen strokes of a drawing, if it was made in Kozu. */
export function pictureInk(data: Data, key: Uint8Array, id: string): unknown {
  const blob = data.photos.get(id);
  if (!blob) return null;
  try { const rec = C.decryptJson<any>(key, id, blob); return rec?.id === id && rec.type === "photo" ? rec.ink ?? null : null; } catch { return null; }
}
