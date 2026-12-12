// Khata: every page (places and people) with its balance, and the month at a glance.
import { usePullRefresh } from "../../lib/refresh";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { saveSettings, useSettings, useBalances, useHoldings } from "../../lib/hooks";
import { summary } from "../../lib/invest";
import { Account, averageSpend, budgetLeft, budgetPace, coverOverspending, leftToPlan, savingsRate, planFor, categoriesFor, catOf, flows, isParty, kindOf, monthKey, periodSummary, today, totals } from "../../lib/money";
import { catIcon, Icon, KIND_ICON } from "../../ui/Icon";
import { Toggle, Button, Chip, Field, Amount, Card, IconButton, Press, Row, Section, Segmented, T, Empty, haptic, rupees, usePrivacy } from "../../ui/kit";
import { formatMoney } from "../../lib/currency";
import { toast } from "../../ui/toast";
import { MovableRows } from "../../ui/MovableRows";
import { reorder } from "../../lib/order";
import { Fab, Screen } from "../../ui/Screen";
import { DatePicker } from "../../ui/DatePicker";
import { font, radius, space, useTheme } from "../../ui/theme";
import { LinearGradient } from "expo-linear-gradient";
import { moveBudget, tagTotals } from "../../lib/actual";

/** "Bank" under "Bank" says nothing; "UPI / Wallet" under "UPI" neither. */
const sameWord = (label: string, name: string) => label.toLowerCase().split(/[^a-z]+/).includes(name.toLowerCase().trim());

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function Khata() {
  const pull = usePullRefresh();
  const t = useTheme();
  const { accounts, txns, bal } = useBalances();
  const [tab, setTab] = useState<"places" | "people" | "month" | "ledger">("places");
  const tot = totals(accounts, bal);
  const holdings = useHoldings();
  const hide = usePrivacy((s) => s.hide);
  const inv = useMemo(() => ({ count: holdings.filter((h) => !h.closed).length, current: summary(holdings, today()).current }), [holdings]);
  const live = accounts.filter((a) => !a.archived);
  // Same order as the place tiles on Today (hold and move there); pages not ordered yet keep their place.
  const order = useSettings().placeOrder || [];
  const places = useMemo(() => {
    const pos = new Map(order.map((id, i) => [id, i]));
    return live.filter((a) => !isParty(a)).map((a, i) => [a, i] as const)
      .sort(([x, i], [y, j]) => (pos.get(x.id) ?? 1e6 + i) - (pos.get(y.id) ?? 1e6 + j)).map(([a]) => a);
  }, [live, order]);
  // Hold and move a place: the same order as the tiles on Today, places hidden there included.
  const movePlace = (from: string, to: string) => {
    saveSettings({ placeOrder: reorder(places.map((a) => a.id), order, from, to) }).catch(() => toast("Could not save the order. Try again.", { error: true }));
  };
  const people = live.filter(isParty).sort((a, b) => Math.abs(bal[b.id] || 0) - Math.abs(bal[a.id] || 0));
  return (
    <Screen topButtons={3} testID="khata" title="Khata" {...pull}>
      <Card pad={false}>
        <LinearGradient colors={[t.accentSoft, t.surface]} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ padding: space.l }}>
        <T v="footnote" c="label2">Mine, after dues and others' money</T>
        <Amount testID="mine" value={tot.mine + inv.current} v="hero" />
        {tot.missing.length ? <T testID="no-rate" v="footnote" c="label3">Not counted (no rate): {tot.missing.map((a) => a.name).join(", ")}</T> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: space.l, rowGap: 14 }}>
          <Mini label="In hand" value={tot.inHand} onPress={() => setTab("places")} />
          <Mini label="Savings & gold" value={tot.other + inv.current} onPress={() => router.push("/invest")} />
          <Mini label="Others owe me" value={tot.owedToMe} c="green" onPress={() => setTab("people")} />
          <Mini label="I owe / hold" value={tot.iOwe} c="red" onPress={() => setTab("people")} />
          {tot.dues ? <Mini label="Card & loan dues" value={tot.dues} c="red" onPress={() => setTab("ledger")} /> : null}
        </View>
        </LinearGradient>
      </Card>
      <View style={{ marginTop: space.l }}>
        <Segmented value={tab} options={[["places", "Places"], ["people", "People"], ["ledger", "Ledger"], ["month", "Month"]]} onChange={(v) => { haptic.tap(); setTab(v); }} />
      </View>
      {tab === "places" ? (
        <Press testID="open-invest" onPress={() => { haptic.tap(); router.push("/invest"); }} scaleTo={0.98}
          style={{ marginTop: space.m, flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 20, backgroundColor: t.surface }}>
          <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: t.green + "22", alignItems: "center", justifyContent: "center" }}>
            <Icon name="chart" size={19} color={t.green} weight="duotone" />
          </View>
          <View style={{ flex: 1 }}>
            <T v="callout">Investments</T>
            <T v="caption" c="label2">{inv.count ? `${inv.count} holdings · ${hide ? "••" : rupees(inv.current)}` : "Shares, funds, FDs, crypto, gold"}</T>
          </View>
          <Icon name="right" size={16} color={t.label3} />
        </Press>
      ) : null}
      {tab === "places" ? (
        <Card pad={false} style={{ marginTop: space.m }}>
          <MovableRows items={places} onMove={movePlace} render={(a, i) => (
            <Row key={a.id} testID={`page-${a.name}`} icon={KIND_ICON[a.kind]} tint={a.color || kindOf(a.kind).tint} title={a.name} sub={[sameWord(kindOf(a.kind).label, a.name) ? "" : kindOf(a.kind).label, a.holder ? `with ${a.holder}` : "", a.hideOnToday ? "Hidden on Today" : ""].filter(Boolean).join(" · ") || undefined}
              right={<Amount currency={a.currency} value={bal[a.id] || 0} c={(bal[a.id] || 0) < 0 ? "red" : "label"} style={{ fontFamily: font.semibold }} />} last={i === places.length - 1} chevron
              onPress={() => router.push({ pathname: "/page/[id]", params: { id: a.id } })} />
          )} />
        </Card>
      ) : null}
      {tab === "places" && places.length > 1 ? <T v="footnote" c="label3" style={{ marginTop: space.s, marginHorizontal: 4 }}>Hold a place to move it.</T> : null}
      {tab === "people" ? (
        people.length ? (
          <Card pad={false} style={{ marginTop: space.m }}>
            {people.map((a, i) => <PersonRow key={a.id} a={a} v={bal[a.id] || 0} last={i === people.length - 1} />)}
          </Card>
        ) : (
          <Card style={{ marginTop: space.m }}><Empty icon="people" title="No people yet" sub="Lend, borrow or hold someone's money, and they get a page here. Try: Rahul ko 500 diye" /></Card>
        )
      ) : null}
      {tab === "month" ? <Month accounts={accounts} txns={txns} /> : null}
      {tab === "ledger" ? <TrialBalance pages={live} bal={bal} /> : null}
    </Screen>
  );
}

function Mini({ label, value, c, onPress }: { label: string; value: number; c?: "green" | "red"; onPress?: () => void }) {
  return (
    <Press onPress={() => { haptic.tap(); onPress?.(); }} scaleTo={0.96} style={{ width: "50%" }}>
      <T v="caption" c="label2">{label}</T>
      <Amount value={value} v="headline" c={value ? c : undefined} />
    </Press>
  );
}

/** Every page with its closing balance in Dr or Cr, like the trial balance in a bahi; totals at the foot.
 *  Tap a page to open its ledger. */
function TrialBalance({ pages, bal }: { pages: Account[]; bal: Record<string, number> }) {
  const t = useTheme();
  const hide = usePrivacy((s) => s.hide);
  const rows = pages.filter((a) => bal[a.id]).sort((a, b) => Math.abs(bal[b.id]) - Math.abs(bal[a.id]));
  const dr = rows.reduce((s, a) => s + Math.max(0, bal[a.id]), 0);
  const cr = rows.reduce((s, a) => s + Math.max(0, -bal[a.id]), 0);
  const { width } = useWindowDimensions();
  const cw = width < 380 ? 76 : 92;
  const n = (v: number) => (hide ? "••" : v ? formatMoney(v, undefined, { bare: true }) : "");
  const cell = { fontSize: width < 380 ? 13 : 14, fontVariant: ["tabular-nums" as const] };
  return (
    <View style={{ marginTop: space.m }}>
      <View style={{ flexDirection: "row", gap: 10, marginBottom: space.m }}>
        <Press testID="open-reports" onPress={() => router.push("/reports")} scaleTo={0.97} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, height: 48, paddingHorizontal: 14, borderRadius: 16, backgroundColor: t.surface }}>
          <Icon name="chart" size={18} color={t.accent} />
          <T v="callout" style={{ flex: 1 }}>Reports</T>
        </Press>
        <Press testID="open-audit" onPress={() => router.push("/audit")} scaleTo={0.97} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, height: 48, paddingHorizontal: 14, borderRadius: 16, backgroundColor: t.surface }}>
          <Icon name="clock" size={18} color={t.accent} />
          <T v="callout" style={{ flex: 1 }}>Changes</T>
        </Press>
      </View>
      <View testID="trial" style={{ borderRadius: 20, backgroundColor: t.surface, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", paddingHorizontal: space.l, paddingVertical: 10, backgroundColor: t.accentSoft }}>
          <T style={{ flex: 1, fontFamily: font.semibold, fontSize: 12, color: t.label2 }}>Page</T>
          <T style={{ width: cw, textAlign: "right", fontFamily: font.semibold, fontSize: 12, color: t.label2 }}>Dr</T>
          <T style={{ width: cw, textAlign: "right", fontFamily: font.semibold, fontSize: 12, color: t.label2 }}>Cr</T>
        </View>
        {rows.map((a) => (
          <Press key={a.id} testID={`tb-${a.name}`} scaleTo={0.99} onPress={() => router.push({ pathname: "/page/[id]", params: { id: a.id, view: "ledger" } })}
            style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, paddingVertical: 12, borderBottomWidth: 0.5, borderColor: t.sep }}>
            <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Icon name={KIND_ICON[a.kind]} size={18} color={a.color || kindOf(a.kind).tint} weight="duotone" />
              <T v="callout" lines={1} style={{ flex: 1 }}>{a.name}</T>
            </View>
            <T style={{ ...cell, width: cw, textAlign: "right", color: t.green, fontFamily: font.medium }}>{n(Math.max(0, bal[a.id]))}</T>
            <T style={{ ...cell, width: cw, textAlign: "right", color: t.red, fontFamily: font.medium }}>{n(Math.max(0, -bal[a.id]))}</T>
          </Press>
        ))}
        <View style={{ flexDirection: "row", paddingHorizontal: space.l, paddingVertical: 12 }}>
          <T style={{ flex: 1, fontFamily: font.bold }}>Total</T>
          <T style={{ ...cell, width: cw, textAlign: "right", fontFamily: font.bold }}>{n(dr)}</T>
          <T style={{ ...cell, width: cw, textAlign: "right", fontFamily: font.bold }}>{n(cr)}</T>
        </View>
      </View>
      <T v="footnote" c="label3" style={{ marginTop: 8, marginHorizontal: 4 }}>Dr: money held or owed to you. Cr: money you owe. Open a page for its full ledger and PDF.</T>
    </View>
  );
}

function PersonRow({ a, v, last }: { a: Account; v: number; last: boolean }) {
  const k = kindOf(a.kind);
  const sub = v > 0 ? "owes you" : v < 0 ? (a.kind === "business" ? "you hold" : "you owe") : "settled";
  return (
    <Row testID={`person-${a.name}`} icon={KIND_ICON[a.kind]} tint={a.color || k.tint} title={a.name} sub={sub}
      right={<Amount currency={a.currency} value={Math.abs(v)} c={v > 0 ? "green" : v < 0 ? "red" : "label2"} style={{ fontFamily: font.semibold }} />} last={last} chevron
      onPress={() => router.push({ pathname: "/page/[id]", params: { id: a.id } })} />
  );
}

function Month({ accounts, txns }: { accounts: Account[]; txns: any[] }) {
  const t = useTheme();
  const hide = usePrivacy((s) => s.hide);
  const [m, setM] = useState(monthKey(today()));
  const [picking, setPicking] = useState(false);
  const sum = useMemo(() => periodSummary(txns, m), [txns, m]);
  const fl = useMemo(() => flows(accounts, txns, m).slice(0, 12), [accounts, txns, m]);
  const [y, mo] = m.split("-").map(Number);
  const shift = (n: number) => {
    const d = new Date(y, mo - 1 + n, 1);
    setM(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    haptic.tap();
  };
  const max = sum.byCat[0]?.[1] || 1;
  const name = (key: string) => {
    const [p, rest] = key.split(/:(.*)/s);
    if (p === "acc") return accounts.find((a) => a.id === rest)?.name || "?";
    return rest;
  };
  const maxFlow = fl[0]?.value || 1;
  return (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: space.l, gap: 8 }}>
        <IconButton icon="left" label="Previous month" size={34} onPress={() => shift(-1)} />
        <Press testID="month-title" onPress={() => { haptic.tap(); setPicking(true); }} scaleTo={0.96} accessibilityLabel={`${MONTHS[mo - 1]} ${y}, choose a month`}
          style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, minHeight: 44 }}>
          <T v="headline">{MONTHS[mo - 1]} {y}</T>
          <Icon name="down" size={16} color={t.label3} />
        </Press>
        <IconButton icon="right" label="Next month" size={34} onPress={() => m < monthKey(today()) && shift(1)} tint={m < monthKey(today()) ? t.label : t.label3} />
      </View>
      <DatePicker visible={picking} onClose={() => setPicking(false)} mode="month" value={m} onPick={setM} />
      <View style={{ flexDirection: "row", gap: 10, marginTop: space.m }}>
        {([["In", sum.income, "green"], ["Out", sum.expense, "label"], ["Kept", sum.kept, sum.kept < 0 ? "red" : "label"]] as const).map(([l, v, c]) => (
          <Card key={l} style={{ flex: 1, padding: 14 }}>
            <T v="caption" c="label2">{l}</T>
            <Amount value={v} v="headline" c={c as any} short />
          </Card>
        ))}
      </View>
      <SpendingPlan key={m} month={m} txns={txns} />
      <Section title="Where it went">
        {sum.byCat.length ? (
          <Card style={{ gap: 14 }}>
            {sum.byCat.map(([cat, v]) => {
              const [, , tint] = catOf("expense", cat);
              return (
                <View key={cat} style={{ gap: 6 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Icon name={catIcon("expense", cat)} size={16} color={tint} />
                    <T v="sub" style={{ flex: 1 }}>{cat}</T>
                    <T v="sub" num style={{ fontFamily: font.semibold }}>{hide ? "••••" : rupees(v)}</T>
                  </View>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: t.fill }}>
                    <View style={{ width: `${(v / max) * 100}%`, height: 6, borderRadius: 3, backgroundColor: tint }} />
                  </View>
                </View>
              );
            })}
          </Card>
        ) : <Card><T v="sub" c="label2" center>No spending this month.</T></Card>}
      </Section>
      {fl.length ? (
        <Section title="How money moved">
          <Card style={{ gap: 12 }}>
            {fl.map((f) => (
              <View key={f.from + f.to} style={{ gap: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <T v="footnote" lines={1} style={{ flexShrink: 1 }}>{name(f.from)}</T>
                  <Icon name="right" size={12} color={t.label3} />
                  <T v="footnote" lines={1} style={{ flex: 1 }}>{name(f.to)}</T>
                  <T v="footnote" num c="label2">{hide ? "••••" : rupees(f.value)}</T>
                </View>
                <View style={{ height: 4, borderRadius: 2, backgroundColor: t.fill }}>
                  <View style={{ width: `${(f.value / maxFlow) * 100}%`, height: 4, borderRadius: 2, backgroundColor: f.from.startsWith("in:") ? t.green : f.to.startsWith("out:") ? t.orange : t.blue }} />
                </View>
              </View>
            ))}
          </Card>
        </Section>
      ) : null}
    </View>
  );
}

function SpendingPlan({ month, txns }: { month: string; txns: any[] }) {
  const t = useTheme();
  const settings = useSettings();
  const plans = settings.spendingPlans || {};
  const rollover = !!settings.budgetRollover;
  // A month without its own targets starts from the latest earlier month's; saving copies them into this month.
  const plan = planFor(plans, month);
  const rows = useMemo(() => budgetLeft(txns, plans, month, rollover), [txns, plans, month, rollover]);
  const avg = useMemo(() => averageSpend(txns, month), [txns, month]);
  const toPlan = useMemo(() => leftToPlan(txns, plan, month), [txns, plan, month]);
  const rate = useMemo(() => { const s = periodSummary(txns, month); return savingsRate(s.income, s.expense); }, [txns, month]);
  const [editing, setEditing] = useState(false);
  const [category, setCategory] = useState("Other");
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [moving, setMoving] = useState<{ from: string; to: string; amount: string } | null>(null);
  const tags = useMemo(() => tagTotals(txns, month).slice(0, 6), [txns, month]);
  const doMove = async () => {
    if (!moving) return;
    const giver = rows.find((r) => r.name === moving.from);
    try {
      const next = moveBudget(plan, moving.from, moving.to, Number(moving.amount), giver?.left);
      await saveSettings({ spendingPlans: { ...plans, [month]: next } });
      setMoving(null);
      haptic.success();
      toast(`${rupees(Number(moving.amount))} ${moving.from} → ${moving.to}`, { action: { label: "Undo", run: () => { void saveSettings({ spendingPlans: { ...plans, [month]: plan } }); } } });
    } catch (e: any) { toast(e?.message || "Could not move the money.", { error: true }); }
  };
  const select = (name: string) => {
    setCategory(name);
    setInput(plan[name] == null ? "" : String(plan[name]));
    setEditing(true);
  };
  const save = async () => {
    if (saving) return;
    const clean = input.trim();
    if (clean && !/^\d+(?:\.\d{1,2})?$/.test(clean)) return toast("Enter an amount with up to two decimal places.", { error: true });
    const amount = Number(clean);
    if (!Number.isSafeInteger(Math.round(amount * 100))) return toast("Amount is too large.", { error: true });
    const next = { ...plan };
    if (clean) next[category] = amount;
    else delete next[category];
    setSaving(true);
    try {
      await saveSettings({ spendingPlans: { ...plans, [month]: next } });
      setEditing(false);
    } catch {
      toast("Could not save the budget. Try again.", { error: true });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Section title="Monthly budget" action={editing ? "Cancel" : "Set target"} onAction={() => editing ? setEditing(false) : select(category)}>
      <Card>
        {/* Every rupee a job: income this month (or the usual income) less what is planned. */}
        {Object.keys(plan).length ? (
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: space.s }}>
            <View style={{ flex: 1 }}>
              <T v="caption" c="label2">{toPlan.expected ? "Left to plan (from usual income)" : "Left to plan"}</T>
              <Amount testID="left-to-plan" value={toPlan.left} v="headline" c={toPlan.left < 0 ? "red" : "label"} />
            </View>
            {rate != null ? <View style={{ alignItems: "flex-end" }}><T v="caption" c="label2">Saved</T><T v="headline" c={rate < 0 ? "red" : "green"}>{rate}%</T></View> : null}
          </View>
        ) : null}
        {rows.map(({ name, left, carried, spent, target }) => {
          const pace = budgetPace(spent, target + carried, month === monthKey(today()) ? today() : `${month}-28`);
          return (
            <Press key={name} onPress={() => select(name)} style={{ minHeight: 52, justifyContent: "center", gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <T v="callout">{name}</T>
                  {carried > 0 ? <T v="caption" c="label2">Includes {rupees(carried)} from last month</T> : null}
                </View>
                <Amount value={Math.abs(left)} c={left < 0 ? "red" : "green"} />
                <T v="caption">{left < 0 ? "over" : "left"}</T>
              </View>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: t.fill, overflow: "hidden" }}>
                <View style={{ width: `${Math.round(pace.share * 100)}%`, height: 4, backgroundColor: left < 0 ? t.red : pace.ahead ? t.orange : t.green }} />
              </View>
            </Press>
          );
        })}
        {rows.some((r) => r.left < 0) && rows.some((r) => r.left > 0) ? (
          <Button testID="cover-over" title="Cover overspending" icon="move" kind="secondary" small style={{ marginTop: space.s, alignSelf: "flex-start" }} onPress={async () => {
            const r = coverOverspending(rows, plan);
            try {
              await saveSettings({ spendingPlans: { ...plans, [month]: r.plan } });
              toast(r.moves.map((m) => `${rupees(m.amount)} ${m.from} → ${m.to}`).join(", "), { action: { label: "Undo", run: () => { void saveSettings({ spendingPlans: { ...plans, [month]: plan } }); } } });
            } catch { toast("Could not move the money. Try again.", { error: true }); }
          }} />
        ) : null}
        {rows.some((r) => r.left > 0) && rows.length > 1 && !moving ? (
          <Button testID="move-budget" title="Move money" icon="move" kind="secondary" small style={{ marginTop: space.s, alignSelf: "flex-start" }}
            onPress={() => { const from = [...rows].sort((a, b) => b.left - a.left)[0].name; setMoving({ from, to: rows.find((r) => r.name !== from)!.name, amount: "" }); }} />
        ) : null}
        {moving ? <View testID="move-form" style={{ gap: space.s, marginTop: space.s }}>
          <T v="caption" c="label2">From</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {rows.filter((r) => r.left > 0).map((r) => <Chip key={r.name} label={`${r.name} · ${rupees(r.left)}`} active={moving.from === r.name} onPress={() => setMoving({ ...moving, from: r.name })} />)}
          </View>
          <T v="caption" c="label2">To</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {rows.filter((r) => r.name !== moving.from).map((r) => <Chip key={r.name} label={r.name} active={moving.to === r.name} onPress={() => setMoving({ ...moving, to: r.name })} />)}
          </View>
          <Field label="Amount" keyboardType="decimal-pad" value={moving.amount} onChangeText={(amount) => setMoving({ ...moving, amount })} />
          <View style={{ flexDirection: "row", gap: space.s }}>
            <Button title="Cancel" kind="secondary" style={{ flex: 1 }} onPress={() => setMoving(null)} />
            <Button testID="move-save" title="Move" style={{ flex: 1 }} disabled={!(Number(moving.amount) > 0) || moving.from === moving.to} onPress={doMove} />
          </View>
        </View> : null}
        {tags.length ? <View style={{ marginTop: space.s, paddingTop: space.s, borderTopWidth: 0.5, borderColor: t.sep, gap: 4 }}>
          <T v="caption" c="label2">Tags this month</T>
          {tags.map((g) => <View key={g.tag} style={{ flexDirection: "row", alignItems: "center", minHeight: 32 }}>
            <T v="callout" style={{ flex: 1 }}>#{g.tag} <T v="caption" c="label2">· {g.count}</T></T>
            <Amount value={g.spent} />
          </View>)}
        </View> : null}
        {Object.keys(avg).length && (!Object.keys(plan).length || editing) ? (
          <Button testID="fill-average" title="Fill from last 3 months" icon="bolt" kind="secondary" small style={{ marginTop: space.s, alignSelf: "flex-start" }} onPress={async () => {
            try {
              await saveSettings({ spendingPlans: { ...plans, [month]: { ...avg, ...plan } } });
              toast(`Targets set for ${Object.keys(avg).length} categories`, { action: { label: "Undo", run: () => { void saveSettings({ spendingPlans: { ...plans, [month]: plan } }); } } });
            } catch { toast("Could not save the budget. Try again.", { error: true }); }
          }} />
        ) : null}
        {Object.keys(plan).length ? (
          <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44, borderTopWidth: 0.5, borderColor: t.sep, marginTop: space.s }}>
            <T v="footnote" c="label2" style={{ flex: 1 }}>Carry unspent to next month</T>
            <Toggle label="Carry unspent to next month" value={rollover} onValueChange={(on) => { void saveSettings({ budgetRollover: on }); }} />
          </View>
        ) : null}
        {!Object.keys(plan).length && !editing ? <T v="footnote" c="label2">Set a category target to track what is left this month.</T> : null}
        {editing ? <View style={{ gap: space.s }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {Array.from(new Set([...categoriesFor("expense").map(([name]) => name), ...Object.keys(plan)])).map((name) => <Chip key={name} label={name} active={category === name} onPress={() => select(name)} />)}
          </View>
          <Field label="Monthly target (clear to remove)" keyboardType="decimal-pad" value={input} onChangeText={setInput} />
          <Button title="Save target" onPress={save} disabled={saving} />
        </View> : null}
      </Card>
    </Section>
  );
}
