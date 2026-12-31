// Card bills: the pieces the bills list and one card's page share. Reading a statement file (with its password),
// typing a bill, and paying it. What a statement says is never sent anywhere: the PDF is read here and not kept.
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { router } from "expo-router";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Linking, ScrollView, TextInput, View } from "react-native";
import { BANKS, bankOf, cardVpa, checkPay, dueWords, isCredit, keyOfCard, last4Of, maskVpa, provedVpa, typedPaise, upiLink, VPA, type BankId, type Bill, type Standing } from "../lib/bills";
import { billFrom, finishPay, knownMobile, openStatement, paidElsewhere, readOpen, saveBill, saveVpa, startPay, tryPasswords, useCardPage, type Opened } from "../lib/billstore";
import { hiddenMoney } from "../lib/currency";
import { copySecret } from "../lib/clip";
import { useDraft } from "../lib/draft";
import { friendlyError } from "../lib/errors";
import { saveSettings, useCards, useSettings, type Card as CardRec } from "../lib/hooks";
import type { Spend } from "../lib/cardspends";
import { CategoryPicker } from "./CategoryPicker";
import { dayText } from "../lib/khata";
import { today } from "../lib/money";
import { checkMail, doneWaiting, fetchWaiting } from "../lib/mailstore";
import { MAX_PDF, type PdfFile } from "../lib/pdf";
import { doneShared } from "../lib/sharedfile";
import { away, newRecId, useVault } from "../lib/vault";
import { Barcode } from "../ui/Barcode";
import { DateField, shortDay } from "../ui/DateField";
import { Badge, Notice, type Tone } from "../ui/glassy";
import { Button, Card, Chip, Field, Press, Row, T, haptic, rupees, usePrivacy } from "../ui/kit";
import { Overlay } from "../ui/Overlay";
import { toast } from "../ui/toast";
import { cardStyle } from "../ui/WalletCard";
import { font, useTheme } from "../ui/theme";

export const inr = (paise: number) => rupees(paise / 100).replace(/\.\d$/, "$&0"); // ₹16,379.50, as on the bill
/** The same, or dots while amounts are hidden. */
export const useInr = () => { const hide = usePrivacy((s) => s.hide); return (paise: number) => (hide ? hiddenMoney("INR") : inr(paise)); };
/** An amount in paise, in dots while amounts are hidden. */
export function Paise({ p, sign, testID, ...rest }: { p: number; sign?: boolean; testID?: string } & Pick<ComponentProps<typeof T>, "v" | "c">) {
  const show = useInr();
  return <T testID={testID} v="callout" num {...rest}>{(sign && p > 0 ? "+" : "") + show(p)}</T>;
}
export const billName = (b: Pick<Bill, "bank" | "last4">) => `${bankOf(b.bank).name} ··${b.last4}`;
export const dueTone = (s: Pick<Standing, "left" | "days">): Tone => (!s.left ? "green" : s.days == null ? "neutral" : s.days < 0 ? "red" : s.days <= 3 ? "orange" : "neutral");
const say = (e: unknown, fallback?: string) => toast(friendlyError(e, fallback), { error: true });

/** The card as a small picture in its own colour. */
export function CardChip({ card, w = 42 }: { card?: Partial<CardRec>; w?: number }) {
  const s = cardStyle(card || { cardType: "payment" });
  return (
    <View importantForAccessibility="no-hide-descendants" style={{ width: w, height: w / 1.5, borderRadius: w * 0.14, borderCurve: "continuous", backgroundColor: s.c, padding: w * 0.12, justifyContent: "flex-end" }}>
      <View style={{ width: w * 0.24, height: w * 0.17, borderRadius: 2, backgroundColor: "#D8B46C" }} />
    </View>
  );
}
export function BillRow({ s, last }: { s: Standing; last?: boolean }) {
  return (
    <Row testID={`bill-${s.key}`} last={last} lead={<CardChip card={s.card as any} />} title={(s.card as any)?.product ? `${(s.card as any).product} ··${s.last4}` : billName(s)}
      sub={s.left && s.bill.due ? `Pay by ${dayText(s.bill.due)}` : `Bill of ${dayText(s.bill.day)}`}
      right={<Paise p={s.left || s.bill.total} c={s.left ? "label" : "label3"} />}
      rightSub={<Badge label={dueWords(s)} tone={dueTone(s)} />}
      onPress={() => router.push({ pathname: "/bill/[key]", params: { key: s.key } })} />
  );
}

// ---------- Reading a statement ----------
type Seen = Extract<Opened, { read: null }>["seen"];
/** `read(uri)` a PDF that is already here, `pick()` one from the phone. Draw `sheets` on the screen. */
export function useStatement(done?: (key: string) => void) {
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState<PdfFile | null>(null);
  const [typed, setTyped] = useState<Seen | null>(null);
  const alive = useRef(true), from = useRef<{ box: string; uid: number } | null>(null);
  const saved = (key: string) => { const w = from.current; from.current = null; if (w) doneWaiting(w, true).then(() => checkMail({ only: w.box })).catch(() => {}); done?.(key); };
  useEffect(() => () => { alive.current = false; }, []);
  const file = async (pdf: PdfFile, password: string) => {
    const got = await readOpen(pdf);
    if (!alive.current) return;
    setLocked(null);
    if (!got.read) { setTyped(got.seen); return toast("Kozu does not know this bank's layout yet. Check the numbers."); }
    const { key, newCard, undo } = await saveBill(billFrom(got.read), password || undefined);
    haptic.success();
    toast(newCard ? "Bill added, with its card in your Wallet" : "Bill added", { action: { label: "Undo", run: () => { undo().catch(say); } } });
    saved(key);
  };
  const open = async (bytes: Uint8Array) => {
    const pdf = openStatement(bytes), pw = await tryPasswords(pdf);
    if (!alive.current) return;
    if (pw == null) setLocked(pdf); else await file(pdf, pw);
  };
  /** A statement waiting in the owner's mail: fetched again, then the same as a file. */
  const mail = async (w: { box: string; uid: number }) => {
    if (busy) return;
    setBusy(true);
    from.current = w;
    try { await open(await fetchWaiting(w)); } catch (e) { say(e, "Could not read that mail."); } finally { if (alive.current) setBusy(false); }
  };
  const read = async (uri: string) => {
    if (busy) return;
    setBusy(true);
    from.current = null;
    const f = new File(uri);
    try {
      if ((f.size || 0) > MAX_PDF) throw new Error("That file is too big to be a card statement.");
      await open(await f.bytes());
    } catch (e) { say(e, "Could not read that PDF."); } finally {
      if (alive.current) setBusy(false);
      try { if (f.exists) f.delete(); } catch {} // the copy made for us; the bank's own file stays where it is
      doneShared();
    }
  };
  const pick = async () => {
    if (busy) return;
    try {
      const r = await away(() => DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true }));
      if (!r.canceled && r.assets?.[0]) await read(r.assets[0].uri);
    } catch (e) { say(e, "Could not open that file."); }
  };
  const sheets = (
    <>
      {locked ? <Unlock pdf={locked} onClose={() => setLocked(null)} onOpen={(p) => file(locked, p)} /> : null}
      {typed ? <TypeBill seen={typed} onClose={() => setTyped(null)} onSaved={(k) => { setTyped(null); saved(k); }} /> : null}
    </>
  );
  return { busy, read, pick, mail, type: () => { from.current = null; setTyped({}); }, sheets };
}

function Unlock({ pdf, onClose, onOpen }: { pdf: PdfFile; onClose: () => void; onOpen: (password: string) => Promise<unknown> }) {
  const [pw, setPw] = useState(""), [bad, setBad] = useState(false), [busy, setBusy] = useState(false);
  const go = () => {
    if (!pw || busy) return;
    setBusy(true); setBad(false);
    setTimeout(async () => { // the button shows its spinner first: checking a password takes a moment
      try {
        // Banks write the letters in capitals or in small ones; a wrong case is the usual slip.
        const hit = [...new Set([pw, pw.trim(), pw.trim().toUpperCase(), pw.trim().toLowerCase()])].find((p) => p && pdf.unlock(p));
        if (hit) await onOpen(hit); else { setBad(true); haptic.error(); }
      } catch (e) { say(e, "Could not read that PDF."); } finally { setBusy(false); }
    }, 30);
  };
  return (
    <Overlay top onClose={onClose} testID="unlock-sheet">
      <T v="headline">This statement is locked</T>
      <T v="footnote" c="label2">The bank's mail says what the password is. Often it is 4 letters of your name and your birth day and month, like RAVI0101.</T>
      <Field testID="unlock-pw" label="Password" secureTextEntry autoFocus autoCapitalize="none" autoCorrect={false} value={pw} onChangeText={(v) => { setPw(v); setBad(false); }} onSubmitEditing={go} />
      {bad ? <T v="footnote" c="red" style={{ marginTop: -8 }}>That password does not open it.</T> : null}
      <Button testID="unlock-go" title="Open" icon="lock" onPress={go} loading={busy} disabled={!pw} />
      <T v="caption" c="label3" center>Kept with the card, so next month opens by itself.</T>
    </Overlay>
  );
}

const plain = (p?: number) => (p == null ? "" : p % 100 ? (p / 100).toFixed(2) : String(p / 100));
/** A bill written by hand, or a statement whose layout Kozu does not know, with what its labels said filled in. */
export function TypeBill({ seen, onClose, onSaved }: { seen: Seen; onClose: () => void; onSaved: (key: string) => void }) {
  const cards = useCards().filter((c) => isCredit(c) && keyOfCard(c));
  const match = cards.find((c) => last4Of(c) === seen.last4) || (seen.last4 || seen.bank ? undefined : cards[0]);
  const [key, setKey] = useState(match ? keyOfCard(match) : undefined);
  const [bank, setBank] = useState<BankId | undefined>(seen.bank);
  const [last4, setLast4] = useState(seen.last4 || "");
  const [day, setDay] = useState(today()), [due, setDue] = useState(seen.due || "");
  const [total, setTotal] = useState(plain(seen.total)), [min, setMin] = useState(plain(seen.min));
  const [busy, setBusy] = useState(false);
  const a = typedPaise(total), m = min ? typedPaise(min) : undefined;
  const who = key ? { bank: key.split("-")[0] as BankId, last4: key.split("-")[1] } : bank && /^\d{4}$/.test(last4) ? { bank, last4 } : null;
  const wrong = !who ? "" : due && due < day ? "The last day to pay is before the bill." : m != null && a != null && m > a ? "The minimum is more than the total." : m === null ? "Check the minimum." : "";
  const save = async () => {
    if (!who || a == null || !due || wrong || busy) return;
    setBusy(true);
    try {
      const r = await saveBill({ ...who, day, due, total: a, min: m || undefined, from: "typed" });
      haptic.success();
      toast("Bill added", { action: { label: "Undo", run: () => { r.undo().catch(say); } } });
      onSaved(r.key);
    } catch (e) { say(e, "Could not save the bill."); setBusy(false); }
  };
  return (
    <Overlay top onClose={onClose} testID="type-bill">
      <T v="headline">{seen.total != null ? "Check this bill" : "Type a bill"}</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
        {cards.map((c) => { const k = keyOfCard(c)!; return <Chip key={k} testID={`type-card-${k}`} label={`${c.bank || "Card"} ··${last4Of(c)}`} active={key === k} onPress={() => setKey(k)} />; })}
        {cards.length ? <Chip label="Other card" icon="add" active={!key} onPress={() => setKey(undefined)} /> : null}
      </ScrollView>
      {!key ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
            {(Object.keys(BANKS) as BankId[]).map((b) => <Chip key={b} testID={`type-bank-${b}`} label={BANKS[b].name} active={bank === b} onPress={() => setBank(b)} />)}
          </ScrollView>
          <Field testID="type-last4" label="Last 4 digits of the card" keyboardType="number-pad" maxLength={4} value={last4} onChangeText={(v) => setLast4(v.replace(/\D/g, ""))} />
        </>
      ) : null}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}><Field testID="type-total" label="Total due" keyboardType="decimal-pad" placeholder="0" value={total} onChangeText={setTotal} /></View>
        <View style={{ flex: 1 }}><Field testID="type-min" label="Minimum due" keyboardType="decimal-pad" placeholder="Optional" value={min} onChangeText={setMin} /></View>
      </View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <DateField testID="type-day" label="Bill of" value={day} onChange={setDay} clearable={false} style={{ flex: 1, marginBottom: 0 }} />
        <DateField testID="type-due" label="Pay by" value={due} onChange={setDue} clearable={false} style={{ flex: 1, marginBottom: 0 }} />
      </View>
      {wrong ? <T v="footnote" c="orange">{wrong}</T> : null}
      <Button testID="type-save" title="Save bill" onPress={save} loading={busy} disabled={!who || a == null || !due || !!wrong} />
    </Overlay>
  );
}

/** The last bills of a card as bars, this one filled. Tap a bar to open that month. */
export function Months({ list, now, onPick }: { list: { id: string; day: string; a: number }[]; now: string; onPick: (id: string) => void }) {
  const t = useTheme(), show = useInr(), top = Math.max(1, ...list.map((x) => x.a)), at = list.findIndex((x) => x.id === now), was = at > 0 ? list[at - 1] : undefined, is = list[at];
  const more = was && is ? is.a - was.a : 0;
  return (
    <Card style={{ gap: 12 }}>
      <T v="footnote" c="label2">{!was || !more ? "Month by month" : `${show(Math.abs(more))} ${more > 0 ? "more" : "less"} than the bill before`}</T>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, height: 112 }}>
        {list.map((x) => (
          <Press key={x.id} onPress={() => onPick(x.id)} accessibilityRole="button" accessibilityLabel={`Bill of ${dayText(x.day)}, ${show(x.a)}`} accessibilityState={{ selected: x.id === now }} style={{ flex: 1, height: 112, justifyContent: "flex-end", alignItems: "center", gap: 6 }}>
            <View style={{ width: "100%", maxWidth: 44, height: Math.max(6, (x.a / top) * 84), borderRadius: 10, borderCurve: "continuous", backgroundColor: x.id === now ? t.accent : t.accent + "33" }} />
            <T v="caption" c={x.id === now ? "label" : "label2"}>{shortDay(x.day).split(" ")[1]}</T>
          </Press>
        ))}
      </View>
    </Card>
  );
}

/** Where a shop belongs, said once: kept as one of the owner's rules, for every spend there. */
export function ShopSheet({ l, onClose }: { l: Spend; onClose: () => void }) {
  const rules = useSettings().rules || [], word = l.name.replace(/,/g, " ").trim();
  const pick = async (category: string) => {
    const old = rules.find((r) => r.category && !r.page && r.contains.toLowerCase() === word.toLowerCase());
    try {
      await saveSettings({ rules: old ? rules.map((r) => (r === old ? { ...r, category } : r)) : [...rules, { id: newRecId(), contains: word, field: "any", category }] });
      haptic.success();
      toast(`${l.name} is ${category} from now on`, { action: { label: "Undo", run: () => { saveSettings({ rules }).catch(say); } } });
      onClose();
    } catch (e) { say(e); }
  };
  return (
    <Overlay top onClose={onClose} testID="shop-sheet">
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}><T v="headline" lines={1} style={{ flex: 1 }}>{l.name}</T><Paise p={Math.abs(l.a)} v="headline" /></View>
      <T v="footnote" c="label2">{dayText(l.day)}. Pick where every spend here belongs.</T>
      <CategoryPicker kind="expense" value={l.cat} onChange={pick} />
    </Overlay>
  );
}

// ---------- Paying ----------
/** The money moved in Khata too, through the review screen like everything else. */
export function bookInKhata(page: string, name: string, paise: number) {
  useDraft.getState().set({ aiAlt: undefined, aiNote: undefined, refining: false, words: [], text: "", source: "import", photo: undefined, pendingIds: [],
    proposals: [{ kind: "transfer", amount: paise / 100, to: page, date: today(), note: "Card bill", text: name, confidence: "low" }] });
  router.push("/review");
}
const usePaid = (s: Standing) => {
  const page = useCardPage(s.card as CardRec | undefined);
  return (a: number, text: string, undo?: () => unknown) => {
    haptic.success();
    toast(text, page && a ? { action: { label: "Add to Khata", run: () => bookInKhata(page.id, billName(s), a) } } : undo ? { action: { label: "Undo", run: () => { undo(); } } } : {});
  };
};

/** After the UPI app: only the owner knows whether it went through (the bank's message settles it by itself later). */
export function DidItGo({ s }: { s: Standing }) {
  const paid = usePaid(s), p = s.open, [busy, setBusy] = useState(false);
  if (!p) return null;
  const answer = async (ok: boolean) => {
    if (busy) return;
    setBusy(true);
    try { await finishPay(s.bill.id, p.id, ok ? "paid" : "failed"); if (ok) paid(p.a, `${inr(p.a)} paid`); } catch (e) { say(e); } finally { setBusy(false); }
  };
  return (
    <View testID="did-it-go" style={{ gap: 12 }}>
      <T v="headline">Did {inr(p.a)} go through?</T>
      <T v="footnote" c="label2">Look in your UPI app if you are not sure. Do not pay again before that.</T>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Button testID="paid-yes" title="Yes, paid" icon="check" small style={{ flex: 1 }} disabled={busy} onPress={() => answer(true)} />
        <Button testID="paid-no" title="No" kind="secondary" small style={{ flex: 1 }} disabled={busy} onPress={() => answer(false)} />
      </View>
      {p.to ? <Button testID="paid-again" title="Open the UPI app again" kind="plain" small onPress={() => Linking.openURL(upiLink(p.to!, `${bankOf(s.bank).name} card`, p.a, `Card ${s.last4}`)).catch(() => say("No UPI app opened."))} /> : null}
    </View>
  );
}

/** Pay a bill: an amount, then the owner's UPI app with everything filled in. Kozu never moves money itself. */
export function PaySheet({ s, onClose }: { s: Standing; onClose: () => void }) {
  const t = useTheme(), b = s.bill, bank = bankOf(b.bank), card = s.card as CardRec | undefined;
  const paid = usePaid(s);
  const [amt, setAmt] = useState("");
  const [vpa, setVpa] = useState<string>(() => {
    if (typeof card?.billUpi === "string" && VPA.test(card.billUpi)) return card.billUpi;
    try { return cardVpa(b.bank, b.last4, { number: String(card?.number || "") }); } catch { return ""; } // IDFC FIRST: the card number is enough
  });
  const [give, setGive] = useState(() => (bank.needs === "mobile" ? knownMobile(card) : ""));
  const [typing, setTyping] = useState(false), [qr, setQr] = useState(false), [busy, setBusy] = useState(false);
  const a = amt ? typedPaise(amt) : s.left;
  const least = b.min && b.min < s.left ? b.min : undefined;
  const before = [b, ...s.past].some((x) => x.pays?.some((p) => p.s === "paid" && p.to === vpa));
  const proved = provedVpa([b, ...s.past], vpa), own = typing || !bank.needs;
  const keepId = async () => {
    try {
      const v = cardVpa(b.bank, b.last4, own ? { typed: give } : bank.needs === "mobile" ? { mobile: give } : { number: give });
      const now = card && (useVault.getState().data.card[card.id] as unknown as CardRec);
      if (now) await saveVpa(now, v, !own && bank.needs === "mobile" ? give.replace(/\D/g, "").slice(-10) : undefined);
      setVpa(v); setTyping(false);
    } catch (e) { say(e); }
  };
  const start = async (how: () => Promise<unknown>) => {
    if (busy || a == null) return;
    setBusy(true);
    try {
      checkPay(b, a, s.left);
      const p = await startPay(b, a, s.left, vpa);
      try { await how(); } catch { await finishPay(b.id, p.id, "failed"); throw new Error("No UPI app opened. Show the QR code or copy the UPI ID instead."); }
      onClose();
    } catch (e) { say(e); } finally { setBusy(false); }
  };
  const link = () => upiLink(vpa, `${bank.name} card`, a!, `Card ${b.last4}`);
  const elsewhere = async () => {
    if (busy || a == null) return;
    setBusy(true);
    try { const undo = await paidElsewhere(b, a, s.left); paid(a, `${inr(a)} marked paid`, undo); onClose(); } catch (e) { say(e); } finally { setBusy(false); }
  };
  const qrPaid = async () => {
    if (busy || a == null) return;
    setBusy(true);
    try { const p = await startPay(b, a, s.left, vpa); await finishPay(b.id, p.id, "paid"); paid(a, `${inr(a)} paid`); onClose(); } catch (e) { say(e); } finally { setBusy(false); }
  };
  if (qr) return (
    <Overlay top onClose={onClose} testID="pay-qr">
      <T v="headline" center>Scan with a UPI app</T>
      <View style={{ alignSelf: "center", padding: 16, borderRadius: 20, backgroundColor: "#fff" }}><Barcode value={link()} width={220} /></View>
      <T v="title" num center>{inr(a!)}</T>
      <T v="footnote" c="label2" center>{maskVpa(vpa)}</T>
      <Button testID="qr-done" title="I paid it" icon="check" onPress={qrPaid} loading={busy} />
      <Button title="Back" kind="plain" small onPress={() => setQr(false)} />
    </Overlay>
  );
  return (
    <Overlay top onClose={onClose} testID="pay-sheet">
      <T v="headline">Pay {billName(b)}</T>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <T style={{ fontFamily: font.semibold, fontSize: 28, color: t.label2 }}>₹</T>
        <TextInput testID="pay-amount" accessibilityLabel="Amount" keyboardType="decimal-pad" value={amt} onChangeText={setAmt} placeholder={plain(s.left)} placeholderTextColor={t.label}
          style={{ flex: 1, fontFamily: font.bold, fontSize: 36, color: t.label, padding: 0, fontVariant: ["tabular-nums"] }} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Chip testID="pay-all" label={`All ${inr(s.left)}`} active={a === s.left} onPress={() => setAmt("")} />
        {least ? <Chip testID="pay-min" label={`Minimum ${inr(least)}`} active={a === least} onPress={() => setAmt(plain(least))} /> : null}
        {vpa && !before && s.left > 100 ? <Chip testID="pay-one" label="₹1 first" active={a === 100} onPress={() => setAmt("1")} /> : null}
      </View>
      {a == null || a > s.left || a < 100 ? <T v="footnote" c="orange">Type an amount from ₹1 up to {inr(s.left)}.</T>
        : a < s.left && a !== 100 ? <T v="footnote" c="label2">The bank charges interest on what stays unpaid.</T> : null}
      {vpa && !typing ? (
        <>
          <Press testID="pay-to" onPress={() => { setGive(vpa); setTyping(true); }} accessibilityLabel="Change the UPI ID" style={{ minHeight: 44, justifyContent: "center" }}>
            <T v="caption" c="label2">To</T>
            <T v="callout" lines={1}>{maskVpa(vpa)}</T>
          </Press>
          {proved ? <Badge label="Your bank confirmed this ID" tone="green" /> : null}
          {a != null && a > 200000 ? <T v="footnote" c="label2">Some UPI apps refuse larger amounts from a link. Then copy the ID and type the amount there.</T> : null}
          {!before ? <Notice icon="info">{`New UPI ID. Your UPI app shows a name before you pay: go on only if it is your card or bank.${b.bank === "axis" ? " Kozu could not confirm Axis's form, so try ₹1 first." : ""}`}</Notice> : null}
          <Button testID="pay-go" title={a != null ? `Pay ${inr(a)}` : "Pay"} icon="upi" loading={busy} disabled={a == null || a < 100 || a > s.left} onPress={() => start(() => Linking.openURL(link()))} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Button testID="pay-show-qr" title="QR code" icon="qr" kind="secondary" small style={{ flex: 1 }} disabled={a == null || a < 100 || a > s.left} onPress={() => setQr(true)} />
            <Button testID="pay-copy" title="Copy ID" icon="copy" kind="secondary" small style={{ flex: 1 }} onPress={() => copySecret("UPI ID", vpa)} />
          </View>
        </>
      ) : (
        <>
          <Field testID="pay-id" label={own ? "The card's UPI ID" : bank.needs === "mobile" ? `Mobile number ${bank.name} has for this card` : "Full card number"} keyboardType={own ? "email-address" : "number-pad"} autoCapitalize="none" autoCorrect={false}
            placeholder={own ? "name@bank" : ""} value={give} onChangeText={setGive} />
          <T v="footnote" c="label2" style={{ marginTop: -8 }}>{own ? `Take it from ${bank.app || "the bank's own app or site"}, never from a message or a call.` : "Kozu makes the card's UPI ID from it, the way the bank says. It stays on this phone."}</T>
          <Button testID="pay-id-save" title="Next" onPress={keepId} disabled={!give.trim()} />
          {bank.needs && !own ? <Button title="Type a UPI ID instead" kind="plain" small onPress={() => { setGive(""); setTyping(true); }} /> : null}
        </>
      )}
      <Button testID="pay-other" title="I paid it another way" kind="plain" small disabled={busy || a == null || a < 100 || a > s.left} onPress={elsewhere} />
    </Overlay>
  );
}
