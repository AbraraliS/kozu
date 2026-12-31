// One card's bill: what is left, by when, and where the money went. Pay it, check it against Khata, look back.
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { bookInKhata, CardChip, billName, DidItGo, dueTone, Months, Paise, PaySheet, ShopSheet, useInr, useStatement } from "../../features/bills";
import { reconcile, type StatementRow } from "../../lib/actual";
import { dueWords, nextBill, type Bill } from "../../lib/bills";
import { linesOf, trend, type Spend } from "../../lib/cardspends";
import { useBills, useCardPage } from "../../lib/billstore";
import { useDraft } from "../../lib/draft";
import { friendlyError } from "../../lib/errors";
import { saveSettings, useAccounts, useSettings, useTxns, type Card as CardRec } from "../../lib/hooks";
import { dayText } from "../../lib/khata";
import { today, type Account } from "../../lib/money";
import type { Proposal } from "../../lib/parse";
import { applyRulesAll } from "../../lib/rules";
import { useVault } from "../../lib/vault";
import { shortDay } from "../../ui/DateField";
import { Badge, Fold, Notice, Progress } from "../../ui/glassy";
import { catIcon } from "../../ui/Icon";
import { Amount, Button, Card, Chip, IconButton, Row, Section, T } from "../../ui/kit";
import { openMenu } from "../../ui/menu";
import { Page } from "../../ui/Page";
import { NavHeader } from "../../ui/Screen";
import { toast } from "../../ui/toast";
import { space, useTheme } from "../../ui/theme";

const FIRST = 25; // rows drawn at first: a long statement opens at once
export default function BillPage() {
  const inr = useInr(), t = useTheme(), insets = useSafeAreaInsets();
  const { key, pay } = useLocalSearchParams<{ key: string; pay?: string }>();
  const s = useBills().find((x) => x.key === key), hidden = useSettings().billHidden || [], settings = useSettings();
  const page = useCardPage(s?.card as CardRec | undefined), txns = useTxns(), accounts = useAccounts() as Account[];
  const [at, setAt] = useState<string>(), [paying, setPaying] = useState(!!pay), [all, setAll] = useState(false), [cat, setCat] = useState(""), [sort, setSort] = useState<Spend | null>(null);
  const st = useStatement((k) => { setAt(undefined); if (k !== key) router.replace({ pathname: "/bill/[key]", params: { key: k } }); });
  const b: Bill | undefined = s && (s.past.find((x) => x.id === at) || s.bill), current = b === s?.bill;
  const seen = useMemo(() => (b ? linesOf(b, settings.rules) : []), [b, settings.rules]);
  const groups = useMemo(() => { const m = new Map<string, number>(); for (const l of seen) if (l.a > 0) m.set(l.cat || "Other", (m.get(l.cat || "Other") || 0) + l.a); return [...m].map(([name, a]) => ({ name, a })).sort((x, y) => y.a - x.a); }, [seen]);
  const months = useMemo(() => (s ? trend([s.bill, ...s.past]) : []), [s]);
  if (!s || !b) return (
    <Page><View style={{ padding: space.l, paddingTop: insets.top + 8, gap: space.l }}><NavHeader title="Card bill" /><T v="sub" c="label2">This bill is gone. Its card may be hidden or deleted.</T></View></Page>
  );
  const spent = groups.reduce((n, g) => n + g.a, 0), next = nextBill([s.bill, ...s.past].map((x) => x.day), today());
  const since = page && current ? txns.filter((x) => x.kind === "expense" && x.from === page.id && x.date > b.day).reduce((n, x) => n + x.amount, 0) : 0;
  const shown = seen.filter((l) => !cat || (l.a > 0 && (l.cat || "Other") === cat)), rows = all ? shown : shown.slice(0, FIRST);
  const doubt = seen.filter((l) => l.again).length;

  const match = () => {
    if (!page || !b.lines) return;
    const list: StatementRow[] = seen.filter((l) => !l.pay).map((l) => ({ date: l.day, amount: Math.abs(l.a) / 100, kind: l.a > 0 ? "expense" : "income", note: l.name, line: l.i }));
    const missing = list.length ? reconcile(list, txns as any, page.id).missing : [];
    if (!missing.length) return toast("Every line is in Khata already");
    const proposals = missing.map((x) => ({ kind: x.kind, amount: x.amount, date: x.date, note: x.note, text: x.note, confidence: "low", ...(x.kind === "expense" ? { from: page.id, category: seen[x.line]?.cat } : { to: page.id, category: "Refund" }) }) as Proposal);
    useDraft.getState().set({ aiAlt: undefined, aiNote: undefined, refining: false, proposals: applyRulesAll(settings.rules, proposals, { accounts }), words: [], text: "", source: "import", photo: undefined, pendingIds: [] });
    router.push("/review");
  };
  const menu = () => openMenu({ title: billName(b), items: [
    { label: "Open a statement", icon: "pdf", onPress: st.pick },
    ...(s.card ? [{ label: "Open the card", icon: "card" as const, onPress: () => router.push({ pathname: "/card/[id]", params: { id: s.card!.id } }) }] : []),
    { label: "Hide this card's bills", icon: "hideEye", onPress: () => {
      saveSettings({ billHidden: [...hidden, s.key] }).then(() => toast("Hidden. A new statement brings it back.", { action: { label: "Undo", run: () => saveSettings({ billHidden: hidden }) } }));
      router.back();
    } },
    { label: "Delete this bill", icon: "trash", danger: true, onPress: async () => {
      try {
        await useVault.getState().remove("bill", b.id);
        toast("Moved to Recycle bin", { action: { label: "Undo", run: () => useVault.getState().put("bill", b as any) } });
        if (s.past.length) setAt(undefined); else router.back();
      } catch (e) { toast(friendlyError(e), { error: true }); }
    } },
  ] });

  return (
    <Page>
      <ScrollView testID="bill" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.l, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40, gap: space.l }}>
        <NavHeader title={billName(b)} right={<IconButton testID="bill-menu" icon="more" label="More" onPress={menu} />} />
        {s.past.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l }} contentContainerStyle={{ gap: 8, paddingHorizontal: space.l }}>
            {[s.bill, ...s.past].slice(0, 24).map((x) => <Chip key={x.id} label={shortDay(x.day)} active={x.id === b.id} onPress={() => { setAt(x.id === s.bill.id ? undefined : x.id); setAll(false); setCat(""); }} />)}
          </ScrollView>
        ) : null}
        <Card style={{ gap: space.m }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
            <View style={{ flex: 1 }}>
              <T v="footnote" c="label2">{!current ? "Total of this bill" : s.left ? "Left to pay" : b.total < 0 ? "The bank owes you" : "Paid in full"}</T>
              <Paise testID="bill-left" p={Math.abs(current && s.left ? s.left : b.total)} v="hero" />
            </View>
            <CardChip card={s.card as any} w={56} />
          </View>
          {current ? <Badge label={dueWords(s)} tone={dueTone(s)} /> : null}
          {current && s.left && s.left < b.total ? <Progress value={1 - s.left / b.total} label={`${inr(b.total - s.left)} of ${inr(b.total)} paid`} /> : null}
          <View style={{ flexDirection: "row" }}>
            {([["Bill", inr(b.total)], ["Minimum", b.min ? inr(b.min) : "–"], ["Pay by", b.due ? shortDay(b.due) : "–"]] as const).map(([l, v]) => (
              <View key={l} style={{ flex: 1 }}><T v="caption" c="label2">{l}</T><T v="callout" num lines={1}>{v}</T></View>
            ))}
          </View>
          {current && s.open ? <DidItGo s={s} /> : current && s.left ? <Button testID="bill-pay" title="Pay" icon="upi" onPress={() => setPaying(true)} /> : null}
        </Card>
        {!b.lines ? <Notice testID="bill-need-pdf" tone="blue" icon="pdf" onPress={st.pick}>Open the PDF statement to see where the money went.</Notice> : null}
        {b.lines && b.proved === false ? <Notice>The lines do not add up to the bank's total. Check them against the PDF.</Notice> : null}
        {doubt ? <Notice>{doubt === 1 ? "One spend is on this bill twice. Check that it is right." : `${doubt} spends are on this bill twice. Check that they are right.`}</Notice> : null}
        {months.length > 1 ? <Months list={months} now={b.id} onPick={(id) => { setAt(id === s.bill.id ? undefined : id); setAll(false); setCat(""); }} /> : null}
        {groups.length ? (
          <Section title="Where it went" style={{ marginTop: space.s }}>
            <Card style={{ gap: 14 }}>
              {groups.slice(0, 6).map((g) => (
                <View key={g.name} style={{ gap: 6 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}><T v="sub">{g.name}</T><Paise p={g.a} v="sub" /></View>
                  <Progress value={spent ? g.a / spent : 0} height={6} label={`${g.name}: ${Math.round((g.a / spent) * 100)}%`} />
                </View>
              ))}
            </Card>
          </Section>
        ) : null}
        {seen.length ? (
          <Section title="Every line" style={{ marginTop: space.s }}>
            {groups.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l, marginBottom: space.m }} contentContainerStyle={{ gap: 8, paddingHorizontal: space.l }}>
                {["", ...groups.map((g) => g.name)].map((g) => <Chip key={g} label={g || "All"} active={cat === g} onPress={() => { setCat(g); setAll(false); }} />)}
              </ScrollView>
            ) : null}
            <Card pad={false}>
              {rows.map((l, i) => (
                <Row key={l.i} testID={`line-${i}`} last={i === rows.length - 1} onPress={l.pay ? undefined : () => setSort(l)} icon={l.pay ? "check" : l.a < 0 ? "refund" : catIcon("expense", l.cat)} tint={l.a < 0 ? t.green : t.accent}
                  title={l.name} sub={`${shortDay(l.day)}${l.again ? " · twice" : l.cat ? ` · ${l.cat}` : ""}`} right={<Paise p={Math.abs(l.a)} sign={l.a < 0} c={l.a < 0 ? "green" : "label"} />} />
              ))}
            </Card>
            {shown.length > rows.length ? <Button title={`Show all ${shown.length}`} kind="plain" small onPress={() => setAll(true)} /> : null}
            {b.proved ? <T v="caption" c="label3" center style={{ marginTop: 8 }}>Every line adds up to the bank's total.</T> : null}
          </Section>
        ) : null}
        {current && (since || next) ? (
          <Card pad={false}>
            {since ? <Row icon="card" title="Spent since this bill" sub="From Khata" right={<Amount value={since} />} last={!next} /> : null}
            {next ? <Row icon="calendar" title="Next bill" sub={next.sure ? undefined : "Going by the last one"} right={shortDay(next.day)} last /> : null}
          </Card>
        ) : null}
        {b.lines && page ? <Button testID="bill-match" title="Check against Khata" icon="link" kind="secondary" onPress={match} /> : null}
        {b.lines && !page && s.card ? <Notice tone="blue" icon="card" onPress={() => router.push({ pathname: "/card-edit", params: { id: s.card!.id } })}>Turn on "Count in my money" for this card to add its spends to Khata.</Notice> : null}
        {b.pays?.length || b.heard?.length ? (
          <Fold title="Payments" count={(b.pays?.length || 0) + (b.heard?.length || 0)}>
            <Card pad={false}>
              {[...(b.pays || []).map((p) => ({ id: p.id, d: p.at.slice(0, 10), a: p.a, what: p.s === "failed" ? "Did not go through" : p.s === "started" ? "Not confirmed yet" : p.how === "upi" ? "Paid by UPI" : "Marked paid", ok: p.s === "paid" })),
                ...(b.heard || []).map((h) => ({ id: h.id, d: h.d, a: h.a, what: "The bank says it came in", ok: true }))].sort((x, y) => (x.d < y.d ? 1 : -1)).map((p, i, l) => (
                <Row key={p.id} last={i === l.length - 1} title={p.what} sub={dayText(p.d)} right={<Paise p={p.a} c={p.ok ? "label" : "label3"} />} onPress={page && p.ok ? () => bookInKhata(page.id, billName(b), p.a) : undefined} />
              ))}
            </Card>
          </Fold>
        ) : null}
      </ScrollView>
      {paying && s.left && !s.open ? <PaySheet s={s} onClose={() => setPaying(false)} /> : null}
      {sort ? <ShopSheet l={sort} onClose={() => setSort(null)} /> : null}
      {st.sheets}
    </Page>
  );
}
