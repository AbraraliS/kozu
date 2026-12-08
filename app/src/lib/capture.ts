// Phone-side capture: document scanner (ML Kit), text reading (ML Kit), QR from a photo, SMS inbox.
// Everything here runs on the phone.
import { away } from "./vault";
import TextRecognition from "@react-native-ml-kit/text-recognition";
import { scanFromURLAsync } from "expo-camera";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { PermissionsAndroid, Platform } from "react-native";
import DocumentScanner from "react-native-document-scanner-plugin";
import { listSms } from "../../modules/kosh-sms";
import type { Account, Txn } from "./money";
import { today, isParty } from "./money";
import { readBankSms, matchAccount } from "./sms";
import type { Proposal } from "./parse";
import { SETTINGS_ID, useVault } from "./vault";
import { saveSettings, type Settings } from "./hooks";

/** Camera with edge detection and auto-crop. Returns image uris (front, back...) or [] if cancelled. */
export async function scanDocuments(max = 2): Promise<string[]> {
  const r = await away(() => DocumentScanner.scanDocument({ maxNumDocuments: max, croppedImageQuality: 92 } as any));
  return (r?.scannedImages || []) as string[];
}

export async function pickImage(): Promise<string | null> {
  const r = await away(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 }));
  return r.canceled ? null : r.assets[0].uri;
}

/** Several images at once (payment screenshots in a batch). */
export async function pickImages(max = 10): Promise<string[]> {
  const r = await away(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsMultipleSelection: true, selectionLimit: max }));
  return r.canceled ? [] : r.assets.map((a) => a.uri);
}

export async function readText(uri: string) {
  const r = await TextRecognition.recognize(uri);
  return r.text || "";
}

/** Read text from the photo turned by 90 or 270 degrees: a card held sideways in the shot. */
export async function readTextTurned(uri: string, deg: 90 | 270) {
  const r = await manipulateAsync(uri, [{ rotate: deg }], { compress: 0.95, format: SaveFormat.JPEG });
  return readText(r.uri);
}

export async function readQr(uri: string) {
  try {
    const found = await scanFromURLAsync(uri, ["qr", "pdf417", "code128", "ean13", "code39", "aztec", "datamatrix"]);
    return found[0] ? { value: found[0].data, format: String(found[0].type) } : null;
  } catch {
    return null;
  }
}

/** Shrink and re-encode as JPEG, returned as base64 (what the vault stores, encrypted). */
export async function jpegBase64(uri: string, maxWidth = 1400, quality = 0.82) {
  const r = await manipulateAsync(uri, [{ resize: { width: maxWidth } }], { compress: quality, format: SaveFormat.JPEG, base64: true });
  return r.base64!;
}

// ---------- SMS ----------
export async function smsPermission(ask = true) {
  if (Platform.OS !== "android") return false;
  const has = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS);
  if (has || !ask) return has;
  return (await away(() => PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS))) === PermissionsAndroid.RESULTS.GRANTED;
}

/** Read new bank/UPI SMS since the last check and add them to the inbox for one-tap confirm. */
let checking: Promise<number> | null = null;
/** Only one check at a time: two at once used to read the same messages twice. */
export function checkSms(settings: Settings, accounts: Account[], txns: Txn[]) {
  checking ||= checkSmsOnce(settings, accounts, txns).finally(() => { checking = null; });
  return checking;
}

/** Remember that a bank message was dealt with (added or skipped). */
export async function markSmsDone(ids: (string | undefined)[]) {
  const add = ids.filter(Boolean) as string[];
  if (!add.length) return;
  const cur = (useVault.getState().data.settings as any)?.[SETTINGS_ID]?.smsDone || [];
  await saveSettings({ smsDone: Array.from(new Set([...add, ...cur])).slice(0, 600) });
}

async function checkSmsOnce(settings: Settings, accounts: Account[], txns: Txn[]) {
  if (!settings.smsOn || !(await smsPermission(false))) return 0;
  // Read the newest settings, not the ones from the last render.
  settings = ((useVault.getState().data.settings as any)?.[SETTINGS_ID] as Settings) || settings;
  if (useVault.getState().status !== "open" || !settings.smsOn) return 0;
  const since = settings.smsSince || Date.now() - 3 * 86400_000;
  const list = await listSms(since, 500);
  const v = useVault.getState();
  if (v.status !== "open" || !v.data.settings[SETTINGS_ID]?.smsOn) return 0;
  const seen = new Set([
    ...Object.values(v.data.pending).map((p: any) => String(p.smsId)),
    ...(settings.smsDone || []),
    ...Object.values(v.data.txn).map((t: any) => t.smsId).filter(Boolean).map(String),
  ]);
  const refs = new Set([...Object.values(v.data.txn), ...Object.values(v.data.pending)].map((t: any) => t.ref).filter(Boolean));
  const add: any[] = [];
  let newest = since;
  for (const m of list) {
    newest = Math.max(newest, m.date + 1);
    if (seen.has(String(m._id))) continue;
    const s = readBankSms(m.body, m.address);
    if (!s || (s.ref && refs.has(s.ref))) continue;
    // No card or account number matched: with only one bank (or UPI) page, that is where it went.
    const banks = accounts.filter((a) => !a.archived && (a.kind === "bank" || (s.method === "upi" && a.kind === "wallet")));
    const acc = matchAccount(s, accounts, m.address) || (banks.length === 1 ? banks[0] : undefined);
    const d = new Date(m.date);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const party = accounts.find((a) => isParty(a) && s.party && a.name.toLowerCase() === s.party.toLowerCase());
    const note = s.party ? titleCase(s.party) : s.method === "atm" ? "ATM" : "";
    const summary = [s.direction === "out" ? "Debited" : "Credited", `INR ${s.amount}`, s.method === "other" ? "" : s.method?.toUpperCase()].filter(Boolean).join(" ");
    let proposal: Proposal;
    if (s.method === "atm") proposal = { kind: "transfer", amount: s.amount, from: acc?.id, to: accounts.find((a) => a.kind === "cash")?.id, note: "ATM withdrawal", date, time, confidence: "high", text: summary };
    else if (party) proposal = s.direction === "out"
      ? { kind: "transfer", amount: s.amount, from: acc?.id, to: party.id, note, date, time, confidence: "high", text: summary }
      : { kind: "transfer", amount: s.amount, from: party.id, to: acc?.id, note, date, time, confidence: "high", text: summary };
    else proposal = s.direction === "out"
      ? { kind: "expense", amount: s.amount, from: acc?.id, category: s.category || "Other", note, date, time, confidence: "high", text: summary }
      : { kind: "income", amount: s.amount, to: acc?.id, category: s.category || "Other", note, date, time, confidence: "high", text: summary };
    Object.assign(proposal, { smsId: String(m._id), ...(s.ref ? { ref: s.ref } : {}) });
    if (s.ref) refs.add(s.ref);
    seen.add(String(m._id));
    add.push({ source: "sms", proposal, raw: summary, smsId: String(m._id), at: m.date, ref: s.ref });
  }
  if (add.length) await v.putMany("pending", add);
  await saveSettings({ smsSince: newest });
  return add.length;
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
export { today };
