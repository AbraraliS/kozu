// Khata › Month: in, out and kept, the budget, where it went and how it moved.
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { View } from "react-native";
import { catOf, flows, monthKey, periodSummary, today, type Account } from "../../lib/money";
import { DatePicker } from "../../ui/DatePicker";
import { catIcon, Icon } from "../../ui/Icon";
import { Amount, Card, IconButton, Press, Row, rupees, Section, T, haptic, usePrivacy } from "../../ui/kit";
import { font, space, useTheme } from "../../ui/theme";
import { SpendingPlan } from "./Budget";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function Month({ accounts, txns }: { accounts: Account[]; txns: any[] }) {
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
        <IconButton icon="left" label="Previous month" size={44} onPress={() => shift(-1)} />
        <Press testID="month-title" onPress={() => { haptic.tap(); setPicking(true); }} scaleTo={0.96} accessibilityLabel={`${MONTHS[mo - 1]} ${y}, choose a month`}
          style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, minHeight: 44 }}>
          <T v="headline">{MONTHS[mo - 1]} {y}</T>
          <Icon name="down" size={16} color={t.label3} />
        </Press>
        <IconButton icon="right" label="Next month" size={44} onPress={() => m < monthKey(today()) && shift(1)} tint={m < monthKey(today()) ? t.label : t.label3} />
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
      <Card pad={false} style={{ marginTop: space.m }}>
        <Row testID="open-checkup" icon="chart" tint={t.accent} title="Month check-up" sub="What changed, repeats and doubles" chevron last onPress={() => router.push({ pathname: "/checkup", params: { month: m } })} />
      </Card>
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
