// The owner's Gmail accounts, and the bank mail read from them. Off until an account is added. Each account's app password
// is one locked record on this phone: never synced, not in backups, not in the bin. Of a mail only the bill or the payment
// is kept; the mail and its PDF are gone once read. Nothing of it goes to Kozu AI.
import { useMemo } from "react";
import { mailSupported, openGmail } from "../../modules/kosh-mail";
import { bankOf, placeBill, settle, type BankId, type Bill } from "./bills";
import { planCardSms } from "./billsms";
import { billFrom, openStatement, readOpen, saveBill, tryPasswords } from "./billstore";
import { sha256B64 } from "./crypto";
import { useSettings, type Card, type Settings } from "./hooks";
import { Imap, MailError, type MailProblem, type Wire } from "./imap";
import { asSms, FIND_ALERTS, FIND_BILLS, isCardStatement, openMail, productOf, readAlert, signedBy, type Mail } from "./mail";
import { MAX_PDF } from "./pdf";
import { planSms } from "./sms";
import { SETTINGS_ID, useVault } from "./vault";
import type { Account } from "./money";

/** A statement that needs the owner: its password is not known, or its layout is not. */
export type Waiting = { uid: number; bank: BankId; at: number; why: "locked" | "check" };
export type MailBox = {
  id: string; email: string; pass: string; /** Suggest spends too, not only bills and payments. */ spends?: boolean;
  /** Read up to here; the numbers mean nothing when Gmail renumbers (uidv). */ uidv?: number; bills?: number; alerts?: number;
  tried?: number; ok?: number; problem?: MailProblem; waiting?: Waiting[]; createdAt?: number;
};
const vault = () => useVault.getState();
const boxOf = (id: string) => vault().data.mail[id] as unknown as MailBox | undefined;
export const allBoxes = () => Object.values(vault().data.mail) as unknown as MailBox[];
export function useMailBoxes() { const m = useVault((s) => s.data.mail); return useMemo(() => (Object.values(m) as unknown as MailBox[]).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)), [m]); }
/** Every waiting statement, the newest first. */
export function useWaiting() { const list = useMailBoxes(); return useMemo(() => list.flatMap((b) => (b.waiting || []).map((w) => ({ ...w, box: b.id }))).sort((a, b) => b.at - a.at), [list]); }
export { mailSupported };

let line: () => Promise<Wire> = openGmail;
/** Tests talk to a pretend server. */
export const setMailLine = (f: () => Promise<Wire>) => { line = f; };
async function connect(email: string, pass: string) {
  let wire: Wire;
  try { wire = await line(); } catch (e: any) { throw new MailError("offline", /certificate|trust|ssl/i.test(String(e?.message)) ? "The connection to Gmail is not safe on this network. Nothing was sent." : "Could not reach Gmail. Check your internet."); }
  return Imap.open(wire, email, pass);
}
/** Writes only while the account is still there: one removed during a check does not come back. */
async function note(id: string, patch: Partial<MailBox>) {
  const b = vault().status === "open" ? boxOf(id) : undefined;
  if (b) await vault().put("mail", { ...b, ...patch } as any);
}

/** Tries the sign-in first; only a password that works is kept. */
export async function addBox(email: string, pass: string, spends: boolean) {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@"\\]+@[^\s@"\\]+\.[a-z]{2,}$/.test(e)) throw new MailError("password", "Check the email address.");
  const c = await connect(e, pass);
  try { await c.look(); } finally { void c.close(); }
  if (vault().status !== "open") throw new Error("Kozu locked. Try again.");
  const old = allBoxes().find((b) => b.email === e);
  return (await vault().put("mail", { ...(old || { spends }), email: e, pass, problem: undefined } as any)) as unknown as MailBox;
}
export const removeBox = (id: string) => vault().remove("mail", id, { forever: true });
export const setSpends = (id: string, spends: boolean) => note(id, { spends });

// ---------- Reading ----------
const DAY = 86400_000, EVERY = 30 * 60_000;
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));
const live = (id: string) => vault().status === "open" && !!boxOf(id);
/** The same mail in two of the owner's accounts has one Message-ID. */
const nameOf = (m: Mail, fallback: string, from: "m" | "c") => `${from}:${sha256B64(new TextEncoder().encode(m.headers.find((h) => h[0] === "message-id")?.[1] || fallback)).slice(0, 16)}`;
export type Found = { bills: number; paid: number; spends: number };

let busy: Promise<Found> | null = null;
/** New bank mail in every account. Accounts are read side by side; what they say is filed one by one. */
export function checkMail(how: { /** Look back a year for statements. */ older?: boolean; only?: string } = {}): Promise<Found> {
  // One check at a time; a new wish (another account, a longer look back) waits its turn.
  if (busy) return busy.catch(() => {}).then(() => checkMail(how));
  return (busy = (async () => {
    const found: Found = { bills: 0, paid: 0, spends: 0 }, boxes = allBoxes().filter((b) => !how.only || b.id === how.only);
    let turn: Promise<unknown> = Promise.resolve();
    const oneByOne = <X>(f: () => Promise<X>) => { const p = turn.then(f, f); turn = p.catch(() => {}); return p; };
    await Promise.all(boxes.map((b) => readBox(b, !!how.older, found, oneByOne).catch(async (e) => {
      await note(b.id, { tried: Date.now(), problem: e instanceof MailError ? e.code : "server" }).catch(() => {});
      if (boxes.length === 1) throw e;
    })));
    return found;
  })().finally(() => { busy = null; }));
}
/** By itself after Kozu opens: rarely, and never again with a password Gmail refused. */
export async function checkMailQuietly() {
  if (!mailSupported() || busy || vault().status !== "open") return;
  if (allBoxes().some((b) => b.problem !== "password" && b.problem !== "off" && Date.now() - (b.tried || 0) > EVERY)) await checkMail().catch(() => {});
}

async function readBox(b: MailBox, older: boolean, found: Found, oneByOne: <X>(f: () => Promise<X>) => Promise<X>) {
  const c = await connect(b.email, b.pass);
  try {
    await c.look();
    const same = b.uidv === c.uidValidity, end = Math.max(0, c.uidNext - 1), first = !same || !b.alerts;
    if (!same) await note(b.id, { uidv: c.uidValidity, bills: 0, alerts: 0, waiting: [] });
    // Statements first, so a payment finds its bill.
    const from = same && !older ? b.bills || 0 : 0;
    for (const uid of await c.search(`${FIND_BILLS}${from ? "" : ` newer_than:${older ? 400 : 100}d`}`, from)) {
      if (!live(b.id)) return;
      if (((await c.sizes([uid])).get(uid) || 0) < MAX_PDF * 1.4) {
        let raw: Uint8Array | undefined, at = 0;
        await c.read([uid], (m) => { raw = m.body; at = m.at; });
        if (raw) await oneByOne(() => fileStatement(b.id, uid, at, raw!, found));
      }
      if (!older) await note(b.id, { bills: uid });
    }
    const uids = await c.search(`${FIND_ALERTS}${first ? " newer_than:45d" : ""}`, first ? 0 : b.alerts), sms: ReturnType<typeof asSms>[] = [], spends: typeof sms = [];
    for (let i = 0; i < uids.length; i += 25) {
      if (!live(b.id)) return;
      const got: { body: Uint8Array; at: number; uid: number }[] = [];
      await c.read(uids.slice(i, i + 25), (m) => got.push({ body: m.body!, at: m.at, uid: m.uid }), 96 * 1024); // the news stands at the top of the mail
      for (const g of got) {
        const m = openMail(g.body), by = signedBy(m.headers), a = by && readAlert(by, m.text);
        if (a) (a.kind === "paid" ? sms : spends).push(asSms(a, nameOf(m, `${b.id}:${g.uid}`, by === "cred" ? "c" : "m"), g.at));
        await breathe();
      }
    }
    // The first time only the last days are suggested as spends: older ones are in Khata already, or not wanted.
    await oneByOne(() => fileAlerts(b.id, sms, first ? spends.filter((s) => Date.now() - s.date < 3 * DAY) : spends, found));
    await note(b.id, { bills: Math.max(end, b.bills || 0), alerts: Math.max(end, b.alerts || 0), tried: Date.now(), ok: Date.now(), problem: undefined });
  } finally { void c.close(); }
}

async function fileStatement(box: string, uid: number, at: number, raw: Uint8Array, found: Found) {
  await breathe();
  const m = openMail(raw), by = signedBy(m.headers);
  if (!by || by === "cred" || !m.pdfs[0] || !isCardStatement(m.subject) || !live(box)) return;
  const wait = async (why: Waiting["why"]) => {
    const now = boxOf(box)?.waiting || [];
    if (!now.some((w) => w.uid === uid)) await note(box, { waiting: [...now, { uid, bank: by, at, why }].slice(-24) });
  };
  try {
    const pdf = openStatement(m.pdfs[0]), pw = await tryPasswords(pdf);
    if (pw == null) return await wait("locked");
    const got = await readOpen(pdf);
    if (!got.read || got.read.issuer !== by) return await wait("check"); // a bank's mail speaks for its own cards only
    if (!live(box)) return;
    const name = got.read.product || productOf(by, m.subject), bill = { ...billFrom(got.read), ...(name ? { product: name } : {}) }, have = (Object.values(vault().data.bill) as unknown as Bill[]).some((x) => x.bank === bill.bank && x.last4 === bill.last4 && x.day === bill.day && x.from === "pdf");
    if (have) return;
    await saveBill(bill, pw || undefined, true);
    found.bills++;
  } catch { if (live(box)) await wait("check"); }
}
async function fileAlerts(box: string, paid: ReturnType<typeof asSms>[], spends: ReturnType<typeof asSms>[], found: Found) {
  if (!live(box)) return;
  const v = vault(), bills = Object.values(v.data.bill) as unknown as Bill[];
  const changed = planCardSms(paid, bills, Object.values(v.data.card) as unknown as Card[], placeBill).map((x) => settle(x) || x);
  if (changed.length) { await v.putMany("bill", changed as any); found.paid += changed.length; }
  if (!boxOf(box)?.spends || !spends.length) return;
  const s = (vault().data.settings[SETTINGS_ID] || {}) as unknown as Settings, d = vault().data;
  const { add, joined, touched } = planSms(spends.sort((a, b) => a.date - b.date), 0, d as any, s.smsDone || [], (Object.values(d.account) as unknown as Account[]).filter((a) => !a.archived), s.rules);
  if (add.length || joined.length) await vault().putMany("pending", [...add, ...joined]);
  if (touched.length) await vault().putMany("txn", touched);
  found.spends += add.length;
}

/** Fetches a waiting statement again: Kozu did not keep it. */
export async function fetchWaiting(w: { box: string; uid: number }) {
  const b = boxOf(w.box);
  if (!b) throw new Error("That account is gone.");
  const c = await connect(b.email, b.pass);
  try {
    await c.look();
    let raw: Uint8Array | undefined;
    if (c.uidValidity === b.uidv) await c.read([w.uid], (m) => { raw = m.body; });
    const pdf = raw && openMail(raw).pdfs[0];
    if (!pdf) { await doneWaiting(w); throw new Error("That mail is not there any more."); }
    return pdf;
  } finally { void c.close(); }
}
/** Its bill is saved, or not wanted. Payments are looked for again, now that there is a bill for them. */
export async function doneWaiting(w: { box: string; uid: number }, saved?: boolean) {
  const b = boxOf(w.box);
  if (b) await note(w.box, { waiting: (b.waiting || []).filter((x) => x.uid !== w.uid), ...(saved ? { alerts: 0 } : {}) });
}
export const mailSays = (b: MailBox) => (b.problem === "password" ? "Sign in again: Gmail did not accept the app password" : b.problem === "off" ? "Gmail blocked the sign-in. Open Gmail in your browser once" : b.problem === "offline" ? "Could not reach Gmail last time" : b.problem ? "Gmail did not answer as expected" : b.ok ? "" : "Not checked yet");
export function ago(at: number, now = Date.now()) {
  const m = Math.round((now - at) / 60_000);
  return !at ? "not checked yet" : m < 2 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
}
export const waitingName = (w: Waiting) => `${bankOf(w.bank).name} statement`;
export function useMailOn() { const s = useSettings(); return (s.currency || "INR") === "INR" && mailSupported(); }
