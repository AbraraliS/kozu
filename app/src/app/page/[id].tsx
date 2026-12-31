// One khata page: balance, settle up, and every entry with the running balance.
import { friendlyError } from "../../lib/errors";
import { away } from "../../lib/vault";
import { router, useLocalSearchParams } from "expo-router";
import { memo, useMemo, useState } from "react";
import * as Sharing from "expo-sharing";
import Animated, { FadeIn } from "react-native-reanimated";
import { ledger, meaning, periods, side, statementHtml } from "../../lib/ledger";
import { deltaFor, oldestOpen, touches } from "../../lib/postings";
import { FlatList, Modal, Pressable, Share, TextInput, View } from "react-native";
import { useBackClose } from "../../lib/back";
import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBalances, useIpos, useSettings } from "../../lib/hooks";
import { blockedIn } from "../../lib/ipo";
import { reminderText } from "../../lib/recurring";
import { agingBuckets, openItems, simpleInterest } from "../../lib/actual";
import { afterPayment, dayText, dueText, personTotals, statementText } from "../../lib/khata";
import { isLiquid, isParty, kindOf, nowTime, today, type Account, Txn } from "../../lib/money";
import { useVault } from "../../lib/vault";
import { currencyOf, formatMoney, hiddenMoney, homeCurrency, pageCurrency } from "../../lib/currency";
import { Overlay } from "../../ui/Overlay";
import { Icon, KIND_ICON } from "../../ui/Icon";
import { Notice } from "../../ui/glassy";
import { Amount, Button, Card, Chip, IconButton, Press, Segmented, SwipeTabs, T, haptic, usePrivacy } from "../../ui/kit";
import { txnLook } from "../../ui/money";
import { DateField } from "../../ui/DateField";
import { DatePicker } from "../../ui/DatePicker";
import { openMenu } from "../../ui/menu";
import { toast } from "../../ui/toast";
import { Page } from "../../ui/Page";
import { font, space, useTheme } from "../../ui/theme";

export default function AccountPage() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id, view: firstView } = useLocalSearchParams<{ id: string; view?: string }>();
  const { accounts, txns, bal } = useBalances();
  const settings = useSettings();
  const ipos = useIpos();
  const a = accounts.find((x) => x.id === id);
  const [view, setView] = useState<"history" | "ledger">(firstView === "ledger" ? "ledger" : "history");
  const [rate, setRate] = useState(12);
  const per = useMemo(() => periods(today()), []);
  const [pid, setPid] = useState("month");
  const [dates, setDates] = useState({ from: today().slice(0, 8) + "01", to: today() });
  const period = useMemo(() => pid === "dates" ? { id: "dates", label: `${dayText(dates.from)} to ${dayText(dates.to)}`, ...dates } : per.find((x) => x.id === pid)!, [pid, dates, per]);
  const [dueOpen, setDueOpen] = useState(false);
  const sums = useMemo(() => personTotals(id, txns as Txn[]), [id, txns]);
  const led = useMemo(() => (a ? ledger(a, txns as Txn[], accounts, period.from, period.to) : null), [a, txns, accounts, period]);
  const hide = usePrivacy((s) => s.hide);
  const [settling, setSettling] = useState(false);
  const rows = useMemo(() => {
    const mine = txns.filter((x) => touches(x as Txn, id)).slice().reverse(); // oldest first
    let run = a?.opening || 0;
    const out = mine.map((x) => {
      const delta = deltaFor(x as Txn, id);
      run += delta;
      return { t: x, delta, run };
    });
    return out.reverse();
  }, [txns, id, a?.opening]);
  const month = useMemo(() => { const m = today().slice(0, 7), l = rows.filter((r) => r.t.date.slice(0, 7) === m); return { in: l.reduce((n, r) => n + Math.max(0, r.delta), 0), out: l.reduce((n, r) => n - Math.min(0, r.delta), 0) }; }, [rows]);
  if (!a) return null;
  // A page kept in its own currency shows everything in that currency.
  const cur = pageCurrency(a);
  const rupees = (n: number) => formatMoney(n, cur);
  const v = bal[a.id] || 0;
  const k = kindOf(a.kind);
  const party = isParty(a);
  const held = blockedIn(ipos, a.id);
  const headline = party ? (v > 0 ? `${a.name} owes you` : v < 0 ? (a.kind === "business" ? `You hold ${a.name}'s` : `You owe ${a.name}`) : "All settled") : "Balance";
  const since = party && v ? oldestOpen(a.id, Number(a.opening) || 0, a.openingDate, txns as Txn[]) : null;
  const sinceDays = since ? Math.max(0, Math.round((Date.parse(today()) - Date.parse(since)) / 86400000)) : 0;
  // Age of what is open (oldest advance settled first) and a simple-interest preview: shown, never booked.
  const open = party && v && sinceDays > 30 ? openItems(a.id, txns as Txn[], Number(a.opening) || 0, a.openingDate || "0000-00-00") : [];
  const dueDays = party && v && a.due ? Math.round((Date.parse(a.due) - Date.parse(today())) / 86400000) : null;
  const setDue = (due?: string) => { haptic.tap(); useVault.getState().put("account", { ...a, due } as any).then(() => due && toast(`Kozu reminds you on ${dayText(due)}`)).catch((e) => toast(friendlyError(e), { error: true })); };
  const age = open.length ? agingBuckets(open, today()) : null;

  return (
    <Page>
      <SwipeTabs value={view} keys={["history", "ledger"]} onChange={setView}>
      <FlatList showsVerticalScrollIndicator={false}
        data={view === "history" ? rows : []}
        keyExtractor={(r) => r.t.id}
        contentContainerStyle={{ padding: space.l, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }}
        ListHeaderComponent={
          <View>
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: space.l }}>
              <IconButton icon="back" label="Back" onPress={() => router.back()} />
              <View style={{ flexDirection: "row", gap: 8 }}>
                {party && v ? <IconButton testID="page-due" icon="calendar" label={a.due ? `Due ${dayText(a.due)}` : "Set a due date"} tint={a.due ? t.accent : undefined} size={44} onPress={() => (a.due ? openMenu({ title: `Due ${dayText(a.due)}`, items: [
                  { label: "Change", icon: "calendar", onPress: () => setDueOpen(true) }, { label: "Remove due date", icon: "trash", danger: true, onPress: () => setDue(undefined) },
                ] }) : setDueOpen(true))} /> : null}
                {party ? <IconButton testID="page-ipo" size={44} icon="invest" label="IPOs" onPress={() => {
                  const theirs = (settings.demats || []).filter((d) => d.page === a.id);
                  if (!theirs.length) return router.push({ pathname: "/demat", params: { page: a.id } });
                  openMenu({ title: `${a.name}: IPOs`, items: theirs.flatMap((d) => {
                    const more = theirs.length > 1 && d.broker ? ` (${d.broker})` : "";
                    return [
                      { label: `New IPO${more}`, icon: "add" as const, onPress: () => router.push({ pathname: "/ipo-edit", params: { demat: d.id } }) },
                      { label: `PAN and details${more}`, icon: "person" as const, onPress: () => router.push({ pathname: "/demat", params: { id: d.id } }) },
                    ];
                  }) });
                }} /> : null}
                <IconButton size={44} icon="edit" label="Edit page" onPress={() => router.push({ pathname: "/page-edit", params: { id: a.id } })} />
              </View>
            </View>
            <View style={{ borderRadius: 24, overflow: "hidden" }}>
            <View style={{ backgroundColor: (a.color || k.tint) + "1A", alignItems: "center", gap: 6, paddingVertical: space.xl, paddingHorizontal: space.l }}>
              <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: (a.color || k.tint) + "22", alignItems: "center", justifyContent: "center" }}>
                <Icon name={KIND_ICON[a.kind]} size={32} color={a.color || k.tint} />
              </View>
              <T v="title" style={{ marginTop: 8 }}>{a.name}</T>
              <T v="sub" c="label2">{headline}</T>
              <Amount testID="page-balance" currency={cur} value={party ? Math.abs(v) : v} v="hero" c={party ? (v > 0 ? "green" : v < 0 ? "red" : "label") : v < 0 ? "red" : "label"} />
              {since ? <T testID="due-since" v="footnote" c={sinceDays > 30 ? "orange" : "label3"}>Open since {shortDate(since)}{sinceDays ? ` · ${sinceDays} day${sinceDays === 1 ? "" : "s"}` : ""}</T> : null}
              {held ? <T testID="ipo-held" v="footnote" c="label2">{hide ? "Some is blocked for IPOs" : `${rupees(held)} blocked for IPOs · ${rupees(v - held)} free`}</T> : null}
              {dueDays != null ? <T testID="due-on" v="footnote" c={dueDays < 0 ? "orange" : "label2"}>{dueText(dueDays)}</T> : null}
            </View>
            </View>
            <DatePicker visible={dueOpen} onClose={() => setDueOpen(false)} mode="day" value={a.due || today()} onPick={setDue} future />
            {party && sums.count > 1 ? (
              <View testID="person-sums" style={{ flexDirection: "row", gap: 10, marginTop: space.m }}>
                {([["Given", sums.given, "green"], ["Got", sums.got, "label"]] as const).map(([l, n, c]) => <Card key={l} style={{ flex: 1, padding: 12 }}><T v="caption" c="label2">{l}</T><Amount currency={cur} value={n} v="headline" c={c} short /></Card>)}
                <Card style={{ flex: 1, padding: 12 }}><T v="caption" c="label2">Last</T><T v="headline" lines={1}>{shortDate(sums.last)}</T></Card>
              </View>
            ) : null}
            {!party && (month.in || month.out) ? (
              <View testID="page-month" style={{ flexDirection: "row", gap: 10, marginTop: space.m }}>
                {([["In this month", month.in, "green"], ["Out this month", month.out, "label"]] as const).map(([l, n, c]) => <Card key={l} style={{ flex: 1, padding: 12 }}><T v="caption" c="label2">{l}</T><Amount currency={cur} value={n} v="headline" c={n ? c : "label2"} /></Card>)}
              </View>
            ) : null}
            <View style={{ flexDirection: "row", gap: 8, marginTop: space.l }}>
              {party && v > 0 ? <Button testID="remind" title="Remind" icon="send" kind="secondary" small={party} style={{ flex: 1 }}
                onPress={() => away(() => Share.share({ message: reminderText(a.name, v, settings.name, cur) })).catch(() => {})} /> : null}
              {party && v !== 0 ? <Button testID="settle" title="Settle" icon="checkCircle" kind="secondary" small={party} style={{ flex: 1 }} onPress={() => { haptic.tap(); setSettling(true); }} /> : null}
              <Button title="Add" icon="add" kind="secondary" small={party} style={{ flex: 1 }} onPress={() => router.push({ pathname: "/entry", params: { kind: party ? "transfer" : "expense" } })} />
            </View>
            {age && view === "history" ? (
              <Card testID="debt-age" style={{ marginTop: space.l, gap: 8 }}>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {(["0-30", "31-60", "61-90", "90+"] as const).map((b) => (
                    <View key={b} style={{ flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 14, backgroundColor: age[b] ? (b === "90+" || b === "61-90" ? t.orange + "1f" : t.fill) : "transparent" }}>
                      <T v="caption" c="label2">{b} d</T>
                      <T v="footnote" c={age[b] ? "label" : "label3"}>{hide ? "•••" : age[b] ? rupees(Math.abs(age[b])) : "-"}</T>
                    </View>
                  ))}
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <T v="footnote" c="label2" style={{ flex: 1 }}>Interest {rate}% a year{hide ? "" : ` · ${rupees(Math.abs(simpleInterest(open, rate, today())))}`}</T>
                  {[12, 18, 24].map((r) => <Chip key={r} label={`${r}%`} active={rate === r} onPress={() => setRate(r)} />)}
                </View>
              </Card>
            ) : null}
            <View style={{ marginTop: space.xl, marginBottom: space.m }}>
              <Segmented value={view} options={[["history", "History"], ["ledger", "Ledger"]]} onChange={(v) => { haptic.tap(); setView(v); }} />
            </View>
            {view === "ledger" && led ? (
              <Animated.View entering={FadeIn.duration(160)}>
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", marginBottom: space.m }}>
                  {per.map((x) => <Chip key={x.id} label={x.label} active={pid === x.id} onPress={() => setPid(x.id)} />)}
                  <Chip testID="period-dates" icon="calendar" label="Dates" active={pid === "dates"} onPress={() => setPid("dates")} />
                </View>
                {pid === "dates" ? (
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <DateField testID="dates-from" label="From" value={dates.from} clearable={false} style={{ flex: 1 }} onChange={(from) => setDates((d) => ({ from, to: d.to < from ? from : d.to }))} />
                    <DateField testID="dates-to" label="To" value={dates.to} clearable={false} style={{ flex: 1 }} onChange={(to) => setDates((d) => ({ to, from: d.from > to ? to : d.from }))} />
                  </View>
                ) : null}
                <LedgerTable led={led} hide={hide} cur={cur} onOpen={(tid) => tid !== "opening" && router.push({ pathname: "/entry", params: { id: tid } })} />
                <View style={{ flexDirection: "row", alignItems: "center", marginTop: space.m, paddingHorizontal: 4 }}>
                  <View style={{ flex: 1 }}>
                    <T v="footnote" c="label2">{meaning(a, led.closing)}</T>
                    <T v="headline">{hide ? hiddenMoney(cur) : `${rupees(Math.abs(led.closing))} ${side(led.closing)}`}</T>
                  </View>
                  <IconButton testID="ledger-text" icon="send" label="Send as a message" size={44} bg="transparent" onPress={() => away(() => Share.share({ message: statementText(a, led, period.label, settings.name) })).catch(() => {})} />
                  <Button testID="ledger-pdf" title="Share PDF" icon="share" small onPress={async () => {
                    try {
                      const html = statementHtml(a, led, period.label, (n) => rupees(n), new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }));
                      const Print = await import("expo-print"); // loaded on use: older builds without it still open the page
                      const { uri } = await Print.printToFileAsync({ html });
                      await away(() => Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: `${a.name} ledger`, UTI: "com.adobe.pdf" }));
                    } catch (e: any) { toast(friendlyError(e, "Could not make the PDF"), { error: true }); }
                  }} />
                </View>
              </Animated.View>
            ) : null}
          </View>
        }
        initialNumToRender={12}
        windowSize={9}
        renderItem={({ item, index }) => <HistoryRow item={item} index={index} last={index === rows.length - 1} accounts={accounts} cur={cur} />}
        ListEmptyComponent={view === "ledger" ? undefined : <Card><T v="sub" c="label2" center>No entries yet{a.opening ? `. Opening balance ${rupees(a.opening)}.` : "."}</T></Card>}
      />
      </SwipeTabs>
      {a && party ? <SettleSheet visible={settling} onClose={() => setSettling(false)} page={a} balance={v} accounts={accounts} /> : null}
    </Page>
  );
}

/** Settle all or part of a balance, in cash, bank or UPI. One entry, with Undo. */
function SettleSheet({ visible, onClose, page, balance, accounts }: { visible: boolean; onClose: () => void; page: any; balance: number; accounts: any[] }) {
  const t = useTheme();
  const cur = pageCurrency(page);
  const rupees = (n: number) => formatMoney(n, cur);
  // One amount per entry: settle only through places in the same currency.
  const places = accounts.filter((x) => !x.archived && isLiquid(x) && !isParty(x) && pageCurrency(x) === cur);
  const [amt, setAmt] = useState("");
  const [via, setVia] = useState<string | undefined>(undefined);
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useBackClose(visible, onClose);
  const full = Math.abs(balance);
  const typed = Number(amt.replace(/[^\d.]/g, ""));
  const value = amt.trim() ? Math.round(typed * 100) / 100 : full;
  const place = via || places[0]?.id;
  const after = afterPayment(balance, value || 0);
  const go = async () => {
    if (!place || !(value > 0) || busy) return;
    setBusy(true);
    try {
      const theyPay = balance > 0;
      const e = { kind: "transfer", amount: value, from: theyPay ? page.id : place, to: theyPay ? place : page.id, note: note.trim() || (after.state === "part" ? "Part payment" : "Settled"), date, time: nowTime(), source: "manual" };
      const rec = await useVault.getState().put("txn", e as any);
      // Nothing is open any more, so its due date goes too.
      const due = page.due;
      if (due && after.state !== "part") await useVault.getState().put("account", { ...page, due: undefined });
      haptic.success();
      onClose();
      setAmt(""); setNote(""); setDate(today());
      toast(after.state === "part" ? `${rupees(value)} recorded, ${rupees(Math.abs(after.left))} left` : "Settled", { action: { label: "Undo", run: async () => {
        await useVault.getState().remove("txn", rec.id, { forever: true });
        if (due && after.state !== "part") await useVault.getState().put("account", { ...(useVault.getState().data.account[page.id] || page), due } as any);
      } } });
    } catch (e) { toast(friendlyError(e, "Could not save the payment."), { error: true }); } finally { setBusy(false); }
  };
  return (
    <Overlay top visible={visible} onClose={onClose} testID="settle-sheet">
          <T v="headline">{balance > 0 ? `${page.name} pays you` : `You pay ${page.name}`}</T>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <T style={{ fontFamily: font.semibold, fontSize: 28, color: t.label2 }}>{currencyOf(cur).symbol}</T>
            <TextInput testID="settle-amount" keyboardType="decimal-pad" value={amt} onChangeText={setAmt} placeholder={String(full)} placeholderTextColor={t.label3}
              style={{ flex: 1, fontFamily: font.bold, fontSize: 36, color: t.label, padding: 0, fontVariant: ["tabular-nums"] }} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Chip testID="settle-all" label={`All ${rupees(full)}`} active={value === full} onPress={() => setAmt("")} />
            <Chip testID="settle-half" label="Half" active={value !== full && value === Math.round(full * 50) / 100} onPress={() => setAmt(String(Math.round(full * 50) / 100))} />
          </View>
          <T testID="settle-after" v="footnote" c={after.state === "over" ? "orange" : "label2"}>
            {after.state === "settled" ? "Nothing left after this." : after.state === "part" ? `${rupees(Math.abs(after.left))} stays open.` : `That is ${rupees(Math.abs(after.left))} more than is open: ${balance > 0 ? `you will owe ${page.name}` : `${page.name} will owe you`}.`}
          </T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {places.map((x) => <Chip key={x.id} testID={`settle-via-${x.name}`} label={x.name} icon={KIND_ICON[x.kind]} active={place === x.id} onPress={() => setVia(x.id)} />)}
          </View>
          {!places.length ? <Notice onPress={() => router.push("/page-edit")}>{`Add a cash or bank page in ${cur} first`}</Notice> : null}
          <DateField testID="settle-date" label="Paid on" value={date} onChange={setDate} clearable={false} style={{ marginBottom: 0 }} />
          <TextInput testID="settle-note" value={note} onChangeText={setNote} placeholder="Note (optional)" placeholderTextColor={t.label3} maxLength={120}
            style={{ height: 48, borderRadius: 24, backgroundColor: t.fill, paddingHorizontal: 16, color: t.label, fontFamily: font.regular, fontSize: 16 }} />
          <Button testID="settle-go" title={after.state === "part" ? `Record ${rupees(value || 0)}` : `Settle ${rupees(value || 0)}`} onPress={go} loading={busy} disabled={!place || !(value > 0)} />
    </Overlay>
  );
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-04" → "4 Dec" (this year) or "4 Dec 25". */
function shortDate(d: string) {
  const [y, m, day] = d.split("-");
  const yr = y === String(new Date().getFullYear()) ? "" : ` ${y.slice(2)}`;
  return `${Number(day)} ${MON[Number(m) - 1]}${yr}`;
}

/** The ledger as a compact table: Date · Particulars · Dr · Cr · Balance (Dr/Cr), with b/f and totals. */
function LedgerTable({ led, hide, onOpen, cur = homeCurrency() }: { led: ReturnType<typeof ledger>; hide: boolean; onOpen: (id: string) => void; cur?: string }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const nar = width < 380; // small phones: tighter columns, smaller digits
  const W = { d: nar ? 38 : 44, a: nar ? 52 : 62, b: nar ? 70 : 82 };
  const n = (v: number) => (hide ? "••" : v ? formatMoney(v, cur, { bare: true }) : "");
  const b = (v: number) => (hide ? "••" : `${formatMoney(Math.abs(v), cur, { bare: true })} ${side(v)}`);
  const cell = { fontFamily: font.regular, fontSize: nar ? 11.5 : 13, fontVariant: ["tabular-nums" as const] };
  const Row = ({ date, what, dr, cr, bal, bold, muted, onPress }: { date: string; what: string; dr: string; cr: string; bal: string; bold?: boolean; muted?: boolean; onPress?: () => void }) => (
    <Press onPress={onPress} disabled={!onPress} scaleTo={0.99} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: nar ? 8 : 12, paddingVertical: 10, gap: nar ? 4 : 6, borderBottomWidth: 0.5, borderColor: t.sep }}>
      <T style={{ ...cell, width: W.d, color: t.label2 }}>{date}</T>
      <T lines={2} style={{ ...cell, flex: 1, color: muted ? t.label2 : t.label, fontFamily: bold ? font.semibold : font.regular, fontStyle: muted ? "italic" : "normal" }}>{what}</T>
      <T style={{ ...cell, width: W.a, textAlign: "right", color: t.green, fontFamily: bold ? font.semibold : font.regular }}>{dr}</T>
      <T style={{ ...cell, width: W.a, textAlign: "right", color: t.red, fontFamily: bold ? font.semibold : font.regular }}>{cr}</T>
      <T style={{ ...cell, width: W.b, textAlign: "right", color: t.label, fontFamily: font.semibold }}>{bal}</T>
    </Press>
  );
  return (
    <View testID="ledger" style={{ borderRadius: 20, backgroundColor: t.surface, overflow: "hidden" }}>
      <View style={{ flexDirection: "row", paddingHorizontal: nar ? 8 : 12, paddingVertical: 9, gap: nar ? 4 : 6, backgroundColor: t.accentSoft }}>
        {[["Date", W.d, "left"], ["Particulars", 0, "left"], ["Dr", W.a, "right"], ["Cr", W.a, "right"], ["Balance", W.b, "right"]].map(([l, w, al]) => (
          <T key={l as string} style={{ fontFamily: font.semibold, fontSize: 12, color: t.label2, textAlign: al as any, ...(w ? { width: w as number } : { flex: 1 }) }}>{l as string}</T>
        ))}
      </View>
      <Row date="" what="Balance b/f" dr="" cr="" bal={b(led.opening)} muted />
      {led.rows.map((r) => (
        <Row key={r.id} date={shortDate(r.date).replace(/ \d+$/, "")} what={r.particulars} dr={n(r.dr)} cr={n(r.cr)} bal={b(r.balance)} onPress={() => onOpen(r.id)} />
      ))}
      {!led.rows.length ? <T v="footnote" c="label3" center style={{ paddingVertical: 14 }}>No entries in this period</T> : null}
      <Row date="" what="Total" dr={n(led.dr)} cr={n(led.cr)} bal={b(led.closing)} bold />
    </View>
  );
}

/** Drawn again only when its own entry, balance or place in the list changes: a page can hold thousands. */
const HistoryRow = memo(function HistoryRow({ item, index, last, accounts, cur }: { item: { t: Txn; delta: number; run: number }; index: number; last: boolean; accounts: Account[]; cur: string }) {
  const t = useTheme();
  const look = txnLook(item.t, accounts);
  return (
    <View style={{ backgroundColor: t.surface, borderTopLeftRadius: index === 0 ? 20 : 0, borderTopRightRadius: index === 0 ? 20 : 0, borderBottomLeftRadius: last ? 20 : 0, borderBottomRightRadius: last ? 20 : 0 }}>
      <Press testID={`page-entry-${index}`} scaleTo={0.99} accessibilityRole="button" accessibilityLabel={look.title}
        onPress={() => router.push({ pathname: "/entry", params: { id: item.t.id } })}
        style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, paddingVertical: 12, gap: 12, borderBottomWidth: last ? 0 : 0.5, borderColor: t.sep }}>
        <View style={{ flex: 1 }}>
          <T v="callout" lines={1}>{look.title}</T>
          <T v="footnote" c="label2" lines={1}>{shortDate(item.t.date)} · {look.sub}</T>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Amount currency={cur} value={item.delta} sign c={item.delta > 0 ? "green" : "label"} style={{ fontFamily: font.semibold }} />
          <Amount currency={cur} value={item.run} v="caption" c="label2" />
        </View>
      </Press>
    </View>
  );
});
