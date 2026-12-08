// Reports: profit & loss, balance sheet and trial balance for a period, from the same postings as every page.
// Share any of them as a PDF.
import { friendlyError } from "../lib/errors";
import { router } from "expo-router";
import * as Sharing from "expo-sharing";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBalances, useHoldings } from "../lib/hooks";
import { holdingValue } from "../lib/invest";
import { periods } from "../lib/ledger";
import { today } from "../lib/money";
import { trialBalance } from "../lib/postings";
import { balanceSheet, profitLoss, type Line } from "../lib/reports";
import { away } from "../lib/vault";
import { Button, Card, Chip, IconButton, Press, Segmented, T, haptic, rupees, usePrivacy } from "../ui/kit";
import { formatMoney, hiddenMoney } from "../lib/currency";
import { toast } from "../ui/toast";
import { font, space, useTheme } from "../ui/theme";

type Tab = "pl" | "bs" | "tb";

export default function Reports() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { accounts, txns } = useBalances();
  const hide = usePrivacy((s) => s.hide);
  const [tab, setTab] = useState<Tab>("pl");
  const per = useMemo(() => periods(today()), []);
  const [pid, setPid] = useState("month");
  const p = per.find((x) => x.id === pid)!;
  const until = p.to && p.to < today() ? p.to : today();
  const pl = useMemo(() => profitLoss(txns as any, p.from, p.to), [txns, p]);
  const holdings = useHoldings();
  // FDs, stocks, gold and other investments count in "Savings & gold" at their value on that date.
  const invLines = useMemo(() => holdings.filter((h) => !h.closed && (!h.start || h.start <= until)).map((h) => ({ id: `h:${h.id}`, name: h.where ? `${h.name} · ${h.where}` : h.name, amount: holdingValue(h, until) })), [holdings, until]);
  const bs = useMemo(() => balanceSheet(accounts, txns as any, until, invLines), [accounts, txns, until, invLines]);
  const tb = useMemo(() => trialBalance(accounts, txns as any, until), [accounts, txns, until]);
  const m = (n: number) => (hide ? hiddenMoney() : rupees(n));
  const asOn = new Date(until + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

  const share = async () => {
    try {
      const Print = await import("expo-print");
      const { uri } = await Print.printToFileAsync({ html: reportHtml(tab, p.label, asOn, pl, bs, tb) });
      await away(() => Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: "Kozu report", UTI: "com.adobe.pdf" }));
    } catch (e: any) { toast(friendlyError(e, "Could not make the PDF"), { error: true }); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <T v="headline" center style={{ flex: 1 }}>Reports</T>
        <IconButton testID="report-share" icon="share" label="Share PDF" onPress={share} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 40, gap: space.m }}>
        <Segmented<Tab> value={tab} options={[["pl", "Profit & loss"], ["bs", "Balance sheet"], ["tb", "Trial balance"]]} onChange={(v) => { haptic.tap(); setTab(v); }} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {per.map((x) => <Chip key={x.id} testID={`rp-${x.id}`} label={x.label} active={pid === x.id} onPress={() => setPid(x.id)} />)}
        </View>

        {tab === "pl" ? (
          <>
            <Block title="Income" lines={pl.income.map((x) => ({ id: x.name, ...x }))} total={pl.totalIncome} m={m} tint={t.green} />
            <Block title="Spending" lines={pl.expense.map((x) => ({ id: x.name, ...x }))} total={pl.totalExpense} m={m} tint={t.red} />
            <Card>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <T v="headline">{pl.net >= 0 ? "Kept" : "Spent more than earned"}</T>
                <T testID="pl-net" v="title3" c={pl.net >= 0 ? "green" : "red"}>{m(Math.abs(pl.net))}</T>
              </View>
              <T v="footnote" c="label3" style={{ marginTop: 4 }}>Split bills count only your share. Balance fixes are left out.</T>
            </Card>
          </>
        ) : null}

        {tab === "bs" ? (
          <>
            <T v="footnote" c="label3">As on {asOn}</T>
            <Block title="Money" lines={bs.money} m={m} onOpen={openPage} />
            <Block title="Savings & gold" lines={bs.invest} m={m} onOpen={openPage} />
            <Block title="Others owe you" lines={bs.owedToMe} m={m} onOpen={openPage} tint={t.green} />
            <Block title="Cards & loans" lines={bs.cards} m={m} onOpen={openPage} tint={t.red} />
            <Block title="You owe others" lines={bs.iOwe} m={m} onOpen={openPage} tint={t.red} />
            <Block title="Below zero" lines={bs.overdrawn} m={m} onOpen={openPage} tint={t.red} />
            {bs.overdrawn.length ? <T v="footnote" c="label3" style={{ marginTop: -6, marginHorizontal: 4 }}>More went out of these than was written in. A cash count or "Cash me 500 hai" fixes it.</T> : null}
            <Card>
              <Pair a="What you have" b={m(bs.assets)} />
              <Pair a="What you owe" b={m(bs.liabilities)} />
              <View style={{ height: 0.5, backgroundColor: t.sep, marginVertical: 8 }} />
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <T v="headline">Net worth</T>
                <T testID="bs-net" v="title3" c={bs.netWorth >= 0 ? "label" : "red"}>{m(bs.netWorth)}</T>
              </View>
            </Card>
          </>
        ) : null}

        {tab === "tb" ? (
          <>
            <T v="footnote" c="label3">As on {asOn}. Every entry is posted twice, so Dr and Cr always match.</T>
            <View style={{ borderRadius: 20, backgroundColor: t.surface, overflow: "hidden" }}>
              <View style={{ flexDirection: "row", paddingHorizontal: 14, paddingVertical: 9, backgroundColor: t.accentSoft }}>
                <T style={{ flex: 1, fontFamily: font.semibold, fontSize: 12, color: t.label2 }}>Account</T>
                <T style={{ width: 92, textAlign: "right", fontFamily: font.semibold, fontSize: 12, color: t.label2 }}>Dr</T>
                <T style={{ width: 92, textAlign: "right", fontFamily: font.semibold, fontSize: 12, color: t.label2 }}>Cr</T>
              </View>
              {tb.rows.map((r) => (
                <View key={r.key} style={{ flexDirection: "row", paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 0.5, borderColor: t.sep }}>
                  <T lines={1} style={{ flex: 1, fontSize: 14, color: t.label }}>{r.name}<T style={{ fontSize: 12, color: t.label3 }}>{r.key.startsWith("exp:") ? "  spending" : r.key.startsWith("inc:") ? "  income" : ""}</T></T>
                  <T style={{ width: 92, textAlign: "right", fontSize: 14, color: t.green, fontVariant: ["tabular-nums"] }}>{r.dr ? (hide ? "••" : rupees(r.dr)) : ""}</T>
                  <T style={{ width: 92, textAlign: "right", fontSize: 14, color: t.red, fontVariant: ["tabular-nums"] }}>{r.cr ? (hide ? "••" : rupees(r.cr)) : ""}</T>
                </View>
              ))}
              <View style={{ flexDirection: "row", paddingHorizontal: 14, paddingVertical: 11 }}>
                <T style={{ flex: 1, fontFamily: font.semibold, fontSize: 14, color: t.label }}>Total</T>
                <T testID="tb-dr" style={{ width: 92, textAlign: "right", fontFamily: font.semibold, fontSize: 14, color: t.label }}>{m(tb.dr)}</T>
                <T testID="tb-cr" style={{ width: 92, textAlign: "right", fontFamily: font.semibold, fontSize: 14, color: t.label }}>{m(tb.cr)}</T>
              </View>
            </View>
            <T v="footnote" c={tb.balanced ? "green" : "red"}>{tb.balanced ? "Balanced" : "Not balanced: please report this"}</T>
          </>
        ) : null}
        <Button title="Changes to entries" icon="clock" kind="secondary" onPress={() => router.push("/audit")} />
      </ScrollView>
    </View>
  );
}

const openPage = (id: string) => (id.startsWith("h:") ? router.push({ pathname: "/holding", params: { id: id.slice(2) } }) : router.push({ pathname: "/page/[id]", params: { id, view: "ledger" } }));

function Block({ title, lines, total, m, tint, onOpen }: { title: string; lines: Line[]; total?: number; m: (n: number) => string; tint?: string; onOpen?: (id: string) => void }) {
  const t = useTheme();
  if (!lines.length) return null;
  const sum = total ?? lines.reduce((s, x) => s + x.amount, 0);
  return (
    <View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 6, marginHorizontal: 4 }}>
        <T v="label" c="label2" style={{ textTransform: "uppercase", letterSpacing: 0.5 }}>{title}</T>
        <T v="label" style={{ color: tint || t.label2, fontFamily: font.semibold }}>{m(sum)}</T>
      </View>
      <View style={{ borderRadius: 18, backgroundColor: t.surface, overflow: "hidden" }}>
        {lines.map((x, i) => (
          <Press key={x.id} disabled={!onOpen} onPress={() => onOpen?.(x.id)} scaleTo={0.99}
            style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, minHeight: 46, borderBottomWidth: i === lines.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
            <T v="callout" lines={1} style={{ flex: 1 }}>{x.name}</T>
            <T v="callout" style={{ fontVariant: ["tabular-nums"] }}>{m(x.amount)}</T>
          </Press>
        ))}
      </View>
    </View>
  );
}

function Pair({ a, b }: { a: string; b: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 }}>
      <T v="callout" c="label2">{a}</T>
      <T v="callout">{b}</T>
    </View>
  );
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const inr = (n: number) => formatMoney(n);

/** The current report as a printable page. */
function reportHtml(tab: Tab, period: string, asOn: string, pl: ReturnType<typeof profitLoss>, bs: ReturnType<typeof balanceSheet>, tb: ReturnType<typeof trialBalance>) {
  const rows = (l: { name: string; amount: number }[]) => l.map((x) => `<tr><td>${esc(x.name)}</td><td class=n>${inr(x.amount)}</td></tr>`).join("");
  const sec = (title: string, l: { name: string; amount: number }[]) => (l.length ? `<tr class=h><td colspan=2>${title}</td></tr>${rows(l)}` : "");
  let body = "";
  let title = "";
  if (tab === "pl") {
    title = `Profit &amp; loss · ${esc(period)}`;
    body = `<table>${sec("Income", pl.income)}<tr class=t><td>Total income</td><td class=n>${inr(pl.totalIncome)}</td></tr>${sec("Spending", pl.expense)}<tr class=t><td>Total spending</td><td class=n>${inr(pl.totalExpense)}</td></tr><tr class=t><td>${pl.net >= 0 ? "Kept" : "Overspent"}</td><td class=n>${inr(Math.abs(pl.net))}</td></tr></table>`;
  } else if (tab === "bs") {
    title = `Balance sheet · as on ${esc(asOn)}`;
    body = `<table>${sec("Money", bs.money)}${sec("Savings &amp; gold", bs.invest)}${sec("Others owe you", bs.owedToMe)}<tr class=t><td>What you have</td><td class=n>${inr(bs.assets)}</td></tr>${sec("Cards &amp; loans", bs.cards)}${sec("You owe others", bs.iOwe)}${sec("Below zero", bs.overdrawn)}<tr class=t><td>What you owe</td><td class=n>${inr(bs.liabilities)}</td></tr><tr class=t><td>Net worth</td><td class=n>${inr(bs.netWorth)}</td></tr></table>`;
  } else {
    title = `Trial balance · as on ${esc(asOn)}`;
    body = `<table><tr class=h><td>Account</td><td class=n>Dr</td><td class=n>Cr</td></tr>${tb.rows.map((r) => `<tr><td>${esc(r.name)}</td><td class=n>${r.dr ? inr(r.dr) : ""}</td><td class=n>${r.cr ? inr(r.cr) : ""}</td></tr>`).join("")}<tr class=t><td>Total</td><td class=n>${inr(tb.dr)}</td><td class=n>${inr(tb.cr)}</td></tr></table>`;
  }
  return `<html><head><meta charset=utf-8><style>body{font-family:-apple-system,Roboto,sans-serif;padding:28px;color:#111}h1{font-size:20px;margin:0 0 4px}p{color:#666;margin:0 0 18px;font-size:12px}table{width:100%;border-collapse:collapse;font-size:13px}td{padding:7px 4px;border-bottom:1px solid #eee}.n{text-align:right;font-variant-numeric:tabular-nums}.h td{font-weight:600;background:#f6f1e6}.t td{font-weight:700}</style></head><body><h1>${title}</h1><p>Kozu · made ${esc(new Date().toLocaleDateString("en-IN"))}</p>${body}</body></html>`;
}
