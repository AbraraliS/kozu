// Khata › Month: the monthly budget, moving money between categories, tags.
import { useMemo, useState } from "react";
import { View } from "react-native";
import { moveBudget, tagTotals } from "../../lib/actual";
import { saveSettings, useSettings } from "../../lib/hooks";
import { averageSpend, budgetLeft, budgetPace, categoriesFor, coverOverspending, leftToPlan, monthKey, periodSummary, planFor, savingsRate, today } from "../../lib/money";
import { Amount, Button, Card, Chip, Field, Press, rupees, Section, T, Toggle, haptic } from "../../ui/kit";
import { space, useTheme } from "../../ui/theme";
import { toast } from "../../ui/toast";

export function SpendingPlan({ month, txns }: { month: string; txns: any[] }) {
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
