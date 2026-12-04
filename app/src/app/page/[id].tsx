// One khata page: balance, settle up, and every entry with the running balance.
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { FlatList, Share, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBalances, useSettings } from "../../lib/hooks";
import { reminderText } from "../../lib/recurring";
import { isParty, kindOf, nowTime, today, Txn } from "../../lib/money";
import { useVault } from "../../lib/vault";
import { Icon, KIND_ICON } from "../../ui/Icon";
import { Amount, Button, Card, IconButton, T, haptic, rupees } from "../../ui/kit";
import { txnLook } from "../../ui/money";
import { toast } from "../../ui/toast";
import { font, space, useTheme } from "../../ui/theme";

export default function Page() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { accounts, txns, bal } = useBalances();
  const settings = useSettings();
  const a = accounts.find((x) => x.id === id);
  const rows = useMemo(() => {
    const mine = txns.filter((x) => x.from === id || x.to === id).slice().reverse(); // oldest first
    let run = a?.opening || 0;
    const out = mine.map((x) => {
      const delta = (x.to === id ? x.amount : 0) - (x.from === id ? x.amount : 0);
      run += delta;
      return { t: x, delta, run };
    });
    return out.reverse();
  }, [txns, id, a?.opening]);
  if (!a) return null;
  const v = bal[a.id] || 0;
  const k = kindOf(a.kind);
  const party = isParty(a);
  const headline = party ? (v > 0 ? `${a.name} owes you` : v < 0 ? (a.kind === "business" ? `You hold ${a.name}'s` : `You owe ${a.name}`) : "All settled") : "Balance";
  const cash = accounts.find((x) => x.kind === "cash")?.id;
  const settle = async () => {
    if (!v || !cash) return;
    const e = v > 0
      ? { kind: "transfer", amount: v, from: a.id, to: cash, note: "Settled", date: today(), time: nowTime(), source: "manual" }
      : { kind: "transfer", amount: -v, from: cash, to: a.id, note: "Settled", date: today(), time: nowTime(), source: "manual" };
    const rec = await useVault.getState().put("txn", e as any);
    haptic.success();
    toast("Settled in cash", { action: { label: "Undo", run: () => useVault.getState().remove("txn", rec.id) } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <FlatList showsVerticalScrollIndicator={false}
        data={rows}
        keyExtractor={(r) => r.t.id}
        contentContainerStyle={{ padding: space.l, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 }}
        ListHeaderComponent={
          <View>
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: space.l }}>
              <IconButton icon="back" label="Back" onPress={() => router.back()} />
              <View style={{ flexDirection: "row", gap: 8 }}>
                <IconButton icon="ask" label="Ask AI about this page" tint={t.accent} onPress={() => router.push({ pathname: "/ask", params: { q: `Explain the ${a.name} page: what came in, what went out, and what is left.` } })} />
                <IconButton icon="edit" label="Edit page" onPress={() => router.push({ pathname: "/page-edit", params: { id: a.id } })} />
              </View>
            </View>
            <View style={{ borderRadius: 24, overflow: "hidden" }}>
            <LinearGradient colors={[(a.color || k.tint) + "26", t.surface]} start={{ x: 0, y: 0 }} end={{ x: 0.9, y: 1 }} style={{ alignItems: "center", gap: 6, paddingVertical: space.xl, paddingHorizontal: space.l }}>
              <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: (a.color || k.tint) + "22", alignItems: "center", justifyContent: "center" }}>
                <Icon name={KIND_ICON[a.kind]} size={32} color={a.color || k.tint} />
              </View>
              <T v="title" style={{ marginTop: 8 }}>{a.name}</T>
              <T v="sub" c="label2">{headline}</T>
              <Amount testID="page-balance" value={party ? Math.abs(v) : v} v="hero" c={party ? (v > 0 ? "green" : v < 0 ? "red" : "label") : v < 0 ? "red" : "label"} />
            </LinearGradient>
            </View>
            <View style={{ flexDirection: "row", gap: 10, marginTop: space.l }}>
              {party && v > 0 ? <Button testID="remind" title="Remind" icon="send" kind="secondary" style={{ flex: 1 }}
                onPress={() => Share.share({ message: reminderText(a.name, v, settings.name) })} /> : null}
              {party && v !== 0 ? <Button testID="settle" title="Settle in cash" icon="checkCircle" kind="secondary" style={{ flex: 1 }} onPress={settle} /> : null}
              <Button title="Add entry" icon="add" kind="secondary" style={{ flex: 1 }} onPress={() => router.push({ pathname: "/entry", params: { kind: party ? "transfer" : "expense" } })} />
            </View>
            <T v="title3" style={{ marginTop: space.xxl, marginBottom: space.s, marginLeft: 4 }}>History</T>
          </View>
        }
        renderItem={({ item, index }) => {
          const look = txnLook(item.t as Txn, accounts);
          return (
            <View style={{ backgroundColor: t.surface, borderTopLeftRadius: index === 0 ? 20 : 0, borderTopRightRadius: index === 0 ? 20 : 0, borderBottomLeftRadius: index === rows.length - 1 ? 20 : 0, borderBottomRightRadius: index === rows.length - 1 ? 20 : 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, paddingVertical: 12, gap: 12, borderBottomWidth: index === rows.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
                <View style={{ flex: 1 }}>
                  <T v="callout" lines={1} onPress={() => router.push({ pathname: "/entry", params: { id: item.t.id } })}>{look.title}</T>
                  <T v="footnote" c="label2" lines={1}>{shortDate(item.t.date)} · {look.sub}</T>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <Amount value={item.delta} sign c={item.delta > 0 ? "green" : "label"} style={{ fontFamily: font.semibold }} />
                  <Amount value={item.run} v="caption" c="label2" />
                </View>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={<Card><T v="sub" c="label2" center>No entries yet{a.opening ? `. Opening balance ${rupees(a.opening)}.` : "."}</T></Card>}
      />
    </View>
  );
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-04" → "4 Dec" (this year) or "4 Dec 25". */
function shortDate(d: string) {
  const [y, m, day] = d.split("-");
  const yr = y === String(new Date().getFullYear()) ? "" : ` ${y.slice(2)}`;
  return `${Number(day)} ${MON[Number(m) - 1]}${yr}`;
}
