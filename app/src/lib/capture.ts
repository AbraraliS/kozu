// Phone-side capture: document scanner (ML Kit), text reading (ML Kit), QR from a photo, SMS inbox.
// Everything here runs on the phone.
import { away } from "./vault";
import TextRecognition from "@react-native-ml-kit/text-recognition";
import { scanFromURLAsync } from "expo-camera";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { PermissionsAndroid, Platform } from "react-native";
import DocumentScanner from "react-native-document-scanner-plugin";
import { listSms, clearNotices, listNotices, setNoticeApps } from "../../modules/kosh-sms";
import type { Account, Txn } from "./money";
import { today, isParty } from "./money";
import type { Ipo } from "./ipo";
import { findHints, isShareCredit } from "./ipohints";
import { saveHints } from "./ipoStore";
import { planSms } from "./sms";
import { linesOf } from "./statement";
import { SETTINGS_ID, useVault } from "./vault";
import { saveSettings, type Settings } from "./hooks";
import { checkBills } from "./billstore";
import { inIndia } from "./currency";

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

/** The text of a page as lines, put back together from where each piece sits (tables come out column by column otherwise). */
export async function readLines(uri: string) {
  const r = await TextRecognition.recognize(uri);
  return linesOf(r.blocks.flatMap((b) => b.lines).flatMap((l) => (l.frame ? [{ text: l.text, x: l.frame.left, y: l.frame.top, h: l.frame.height }] : [])));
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

let told = "";
async function checkSmsOnce(settings: Settings, accounts: Account[], txns: Txn[]) {
  // The choice of apps syncs between phones; tell this phone's listener once per change.
  const pick = (settings.noticeApps || []).join();
  if (pick !== told) { told = pick; await setNoticeApps(settings.noticeApps || []).catch(() => {}); }
  const notices = settings.noticeApps?.length ? await listNotices().catch(() => []) : [];
  const smsOk = !!settings.smsOn && (await smsPermission(false));
  if (!smsOk && !notices.length) return 0;
  // Card bills and payments that reached a card have their own list (lib/billsms).
  if (smsOk && inIndia()) await checkBills().catch(() => 0);
  // Read the newest settings, not the ones from the last render.
  settings = ((useVault.getState().data.settings as any)?.[SETTINGS_ID] as Settings) || settings;
  if (useVault.getState().status !== "open") return 0;
  const since = settings.smsSince || Date.now() - 3 * 86400_000;
  // Pages of 500, oldest first: a long backlog is read in full and nothing in between is skipped.
  const PAGE = 500;
  const list: Awaited<ReturnType<typeof listSms>> = [];
  for (let from = since, i = 0; smsOk && i < 6; i++) {
    const page = await listSms(from, PAGE);
    list.push(...page);
    if (page.length < PAGE) break;
    // Same start time as the last message: one that shares its millisecond is not lost (repeats are skipped).
    from = Math.max(...page.map((m) => m.date));
  }
  const v = useVault.getState();
  if (v.status !== "open" || (smsOk && !v.data.settings[SETTINGS_ID]?.smsOn)) return 0;
  const picked = new Set(((v.data.settings[SETTINGS_ID] as any)?.noticeApps || []) as string[]);
  const all = [...list, ...notices.filter((n) => picked.has(n.app)).map((n) => ({ _id: `n:${n.app}:${n.at}`, address: "", title: n.title, body: n.text, date: n.at }))].sort((a, b) => a.date - b.date);
  // Allotment news for IPOs still waiting: only a suggestion on the IPO's page.
  const found = findHints(Object.values(v.data.ipo) as unknown as Ipo[], all);
  if (found.length) await saveHints(found).catch(() => {});
  const { add, joined, touched } = planSms(all.filter((m) => !isShareCredit(m.body)), since, v.data as any, settings.smsDone || [], accounts, settings.rules);
  if (add.length || joined.length) await v.putMany("pending", [...add, ...joined]);
  if (touched.length) await v.putMany("txn", touched);
  // Where the SMS inbox was read up to; app notifications have their own list, emptied once they are saved here.
  if (smsOk) await saveSettings({ smsSince: list.reduce((n, m) => Math.max(n, m.date + 1), since) });
  if (notices.length) await clearNotices(Math.max(...notices.map((n) => n.at))).catch(() => {});
  return add.length;
}

export { today };
