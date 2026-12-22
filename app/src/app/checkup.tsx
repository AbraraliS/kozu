// The month looked over by Kozu itself: no AI, nothing leaves the phone. Ask can explain it when you want.
import { router, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { checkup } from "../lib/checkup";
import { aiConfig, useBalances, useRecurring, useSettings } from "../lib/hooks";
import { dayText } from "../lib/khata";
import { inHome, monthKey, today, type Txn } from "../lib/money";
import { useVault } from "../lib/vault";
import { Amount, Button, Card, IconButton, Row, rupees, Section, T, usePrivacy } from "../ui/kit";
import { Page } from "../ui/Page";
import { space, useTheme } from "../ui/theme";
import { toast } from "../ui/toast";

const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default function Checkup() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { month } = useLocalSearchParams<{ month?: string }>();
  const m = /^\d{4}-\d{2}$/.test(month || "") ? month! : monthKey(today());
  const { accounts, txns } = useBalances();
  const repeating = useRecurring();
  const ai = aiConfig(useSettings());
  const hide = usePrivacy((s) => s.hide);
  const c = useMemo(() => checkup(inHome(txns as Txn[], accounts), m, today()), [txns, accounts, m]);
  const money = (n: number) => (hide ? "••••" : rupees(n));
  const open = (x: Txn) => router.push({ pathname: "/entry", params: { id: x.id } });
  const known = (name: string, amount: number) => repeating.some((r) => (r.note || "").toLowerCase() === name.toLowerCase() || (Math.abs(r.amount - amount) < 1 && name.toLowerCase().includes((r.note || "~").toLowerCase())));
  const diff = c.spent - c.usualOut;
  const title = `${NAMES[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
        <IconButton icon="back" label="Back" size={44} onPress={() => router.back()} />
        <T v="headline" center style={{ flex: 1 }}>{title}</T>
        <View style={{ width: 44 }} />
      </View>
      <ScrollView testID="checkup" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 40 }}>
        <Card>
          <T v="footnote" c="label2">{c.running ? "Spent so far" : "Spent"}</T>
          <Amount value={c.spent} v="hero" />
          <T testID="checkup-usual" v="footnote" c={c.months && diff > c.usualOut * 0.1 ? "orange" : "label2"}>
            {!c.months ? "Nothing earlier to compare with yet." : Math.abs(diff) <= c.usualOut * 0.1 ? "About as usual." : `${money(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than usual${c.running ? " by this day" : ""}.`}
          </T>
          <T v="footnote" c="label2" style={{ marginTop: 4 }}>Income {money(c.income)} · kept {c.kept < 0 ? "−" : ""}{money(Math.abs(c.kept))}</T>
        </Card>
        {c.moved.length ? (
          <Section title="What changed">
            <Card pad={false}>{c.moved.map((x, i) => <Row key={x.name} title={x.name} sub={`Usually ${money(x.usual)}`} right={`${x.diff > 0 ? "+" : "−"}${money(Math.abs(x.diff))}`} rightColor={x.diff > 0 ? "orange" : "green"} last={i === c.moved.length - 1} />)}</Card>
          </Section>
        ) : null}
        {c.unusual.length ? (
          <Section title="Larger than usual">
            <Card pad={false}>{c.unusual.map((x, i) => <Row key={x.t.id} title={x.t.note || x.t.category || "Entry"} sub={`${dayText(x.t.date)} · usually ${money(x.usual)}`} right={money(x.t.amount)} chevron last={i === c.unusual.length - 1} onPress={() => open(x.t)} />)}</Card>
          </Section>
        ) : null}
        {c.twins.length ? (
          <Section title="Maybe written twice">
            <Card pad={false}>{c.twins.map((x, i) => (
              <Row key={x.b.id} title={x.b.note || x.b.category || "Entry"} sub={`${dayText(x.b.date)} · ${money(x.b.amount)}, twice`} last={i === c.twins.length - 1} onPress={() => open(x.b)}
                right={<Button small kind="secondary" title="Remove one" onPress={async () => {
                  const copy = { ...x.b };
                  await useVault.getState().remove("txn", x.b.id);
                  toast("Moved to the bin", { action: { label: "Undo", run: async () => { await useVault.getState().put("txn", copy as any); } } });
                }} />} />
            ))}</Card>
          </Section>
        ) : null}
        {c.repeats.length ? (
          <Section title="Comes back every month">
            <Card pad={false}>{c.repeats.map((x, i) => (
              <Row key={x.name} title={x.name} sub={`${money(x.amount)} · last ${dayText(x.last)}`} last={i === c.repeats.length - 1}
                right={known(x.name, x.amount) ? <T v="footnote" c="label2">On repeat</T> : <Button small kind="secondary" title="Repeat" onPress={async () => {
                  const src = txns.find((y) => y.id === x.ids[0] || x.ids.includes(y.id)) as Txn | undefined;
                  if (!src) return;
                  const r = await useVault.getState().put("recurring", { kind: src.kind, amount: x.amount, from: src.from, to: src.to, category: src.category, note: x.name, every: "month", day: +x.last.slice(8), start: x.last, last: x.last } as any);
                  toast("Kozu asks for it each month", { action: { label: "Undo", run: () => void useVault.getState().remove("recurring", r.id, { forever: true }) } });
                }} />} />
            ))}</Card>
          </Section>
        ) : null}
        {ai ? <Button testID="checkup-ask" title="Ask Kozu AI about it" icon="ask" kind="secondary" style={{ marginTop: space.l }} onPress={() => router.push({ pathname: "/ask", params: { q: `Review ${title}: what stands out, and where could I spend less?` } })} /> : null}
      </ScrollView>
    </Page>
  );
}
