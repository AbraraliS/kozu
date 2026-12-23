// Money pieces shared by Today, Khata and the review sheet.
import { router } from "expo-router";
import { useRef, memo } from "react";
import { Pressable, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import ReanimatedSwipeable, { type SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { useVault } from "../lib/vault";
import { toast } from "./toast";
import { Account, Txn, catOf, kindOf, today, whoseMoney } from "../lib/money";
import { catIcon, Icon, KIND_ICON } from "./Icon";
import { Amount, Press, T, haptic, usePrivacy, rupees } from "./kit";
import { formatMoney, txnCurrency } from "../lib/currency";
import { radius, space, useTheme } from "./theme";
import { openMenu } from "./menu";

export function txnLook(t: Pick<Txn, "kind" | "category" | "from" | "to" | "note"> & { splits?: Txn["splits"] }, accounts: Account[]) {
  const name = (id?: string) => (id?.startsWith("new:") ? id.slice(4) : accounts.find((a) => a.id === id)?.name || "—");
  const acc = (id?: string) => accounts.find((a) => a.id === id);
  if (t.kind === "transfer") {
    const party = [acc(t.from), acc(t.to)].find((a) => a && kindOf(a.kind).party) || (t.to?.startsWith("new:") ? { kind: "person" } : t.from?.startsWith("new:") ? { kind: "person" } : null);
    return {
      icon: party ? KIND_ICON[party.kind] : ("move" as const),
      tint: party ? kindOf(party.kind as any).tint : "#0A84FF",
      title: t.note || `${name(t.from)} → ${name(t.to)}`,
      sub: `${name(t.from)} → ${name(t.to)}`,
    };
  }
  const [cat, , tint] = catOf(t.kind, t.category);
  return {
    icon: catIcon(t.kind, cat),
    tint,
    title: t.note || cat,
    // A split shows who shared it: "Food · Cash · split with Rahul, Amit".
    sub: (t.kind === "expense" ? `${cat} · ${name(t.from)}` : `${cat} · into ${name(t.to)}`) + (t.splits?.length ? ` · split with ${t.splits.filter((x) => x.acct).map((x) => name(x.acct)).join(", ")}` : ""),
  };
}

/** Swipe an entry: left to delete (with Undo), right to edit. Same feel as Crizo's lists. */
type EntryProps = { t: Txn; accounts: Account[]; last?: boolean; onPress?: () => void; showDate?: boolean; testID?: string; swipe?: boolean };
// Redraw a row only when its own entry, the pages or its position change (lists of hundreds stay smooth).
export const EntryRow = memo(EntryRowImpl, (a: EntryProps, b: EntryProps) => a.t === b.t && a.accounts === b.accounts && a.last === b.last && a.showDate === b.showDate && a.swipe === b.swipe && a.testID === b.testID);
let openRow: SwipeableMethods | null = null;
function EntryRowImpl(props: EntryProps) {
  const th = useTheme();
  const ref = useRef<SwipeableMethods>(null);
  if (props.swipe === false || props.t.ipo) return <EntryRowBody {...props} />;
  const t = props.t;
  const del = async () => {
    ref.current?.close();
    haptic.medium();
    const copy = { ...t };
    await useVault.getState().remove("txn", t.id);
    toast("Entry deleted", { action: { label: "Undo", run: () => useVault.getState().put("txn", copy as any) } });
  };
  const edit = () => {
    ref.current?.close();
    router.push({ pathname: "/entry", params: { id: t.id } });
  };
  return (
    <ReanimatedSwipeable
      ref={ref}
      friction={1.6}
      overshootFriction={8}
      leftThreshold={64}
      rightThreshold={64}
      renderLeftActions={(p) => <SwipeAction progress={p} icon="edit" label="Edit" color={th.blue} onPress={edit} />}
      renderRightActions={(p) => <SwipeAction progress={p} icon="trash" label="Delete" color={th.red} onPress={del} />}
      onSwipeableWillOpen={() => haptic.light()}
      // A swipe only shows the button; the tap on it acts, so nothing is deleted by a slip. One row open at a time.
      onSwipeableOpen={() => { if (openRow && openRow !== ref.current) openRow.close(); openRow = ref.current; }}
      onSwipeableClose={() => { if (openRow === ref.current) openRow = null; }}
    >
      <EntryRowBody {...props} />
    </ReanimatedSwipeable>
  );
}

function SwipeAction({ icon, label, color, onPress, progress }: { icon: "edit" | "trash"; label: string; color: string; onPress: () => void; progress: SharedValue<number> }) {
  // Grows out of the edge as the row leaves, so it never shows through the row.
  const st = useAnimatedStyle(() => { const p = Math.min(1.15, progress.get()); return { opacity: Math.max(0, p * 2 - 1), transform: [{ scale: 0.6 + p * 0.4 }] }; });
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} accessibilityRole="button" style={{ width: 88 }}>
      <Animated.View style={[{ flex: 1, alignItems: "center", justifyContent: "center", gap: 3 }, st]}>
        <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: color, boxShadow: "inset 0px 1px 0px rgba(255,255,255,0.4)" }}><Icon name={icon} size={18} color="#fff" /></View>
        <T v="caption" style={{ color }}>{label}</T>
      </Animated.View>
    </Pressable>
  );
}

function EntryRowBody({ t, accounts, last, onPress, showDate, testID }: { t: Txn; accounts: Account[]; last?: boolean; onPress?: () => void; showDate?: boolean; testID?: string }) {
  const th = useTheme();
  const look = txnLook(t, accounts);
  const color = t.kind === "income" ? "green" : t.kind === "expense" ? "label" : "label2";
  return (
    <Press testID={testID} onPress={onPress ?? (() => router.push({ pathname: "/entry", params: { id: t.id } }))} scaleTo={0.99}
      onLongPress={() => openMenu({ title: look.title, sub: formatMoney(t.amount, txnCurrency(t, accounts)), items: [
        { label: t.ipo ? "Open" : "Edit", icon: t.ipo ? "right" : "edit", onPress: () => router.push({ pathname: "/entry", params: { id: t.id } }) },
        { label: "Book again today", icon: "repeat", onPress: async () => { const { id, createdAt, ipo, ipoKey, ...rest } = t as any; await useVault.getState().put("txn", { ...rest, date: today(), time: undefined } as any); toast("Added for today"); } },
        { label: "Ask AI about this", icon: "ask", onPress: () => router.push({ pathname: "/ask", params: { q: `Tell me about my ${look.title} spending: how often and how much.` } }) },
        ...(t.ipo ? [] : [{ label: "Delete", icon: "trash" as const, danger: true, onPress: async () => { const copy = { ...t }; await useVault.getState().remove("txn", t.id); toast("Entry deleted", { action: { label: "Undo", run: () => useVault.getState().put("txn", copy as any) } }); } }]),
      ] })}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: space.l, gap: space.m }}>
        <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: look.tint + "22", alignItems: "center", justifyContent: "center" }}>
          <Icon name={look.icon as any} size={20} color={look.tint} />
        </View>
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", paddingVertical: 12, paddingRight: space.l, borderBottomWidth: last ? 0 : 0.5, borderColor: th.sep, gap: 8 }}>
          <View style={{ flex: 1 }}>
            <T v="callout" lines={1}>{look.title}</T>
            <T v="footnote" c="label2" lines={1}>{showDate ? `${t.date.slice(8)}/${t.date.slice(5, 7)} · ` : t.time ? `${t.time} · ` : ""}{look.sub}</T>
          </View>
          <Amount currency={txnCurrency(t, accounts)} value={t.kind === "expense" ? -t.amount : t.amount} sign={t.kind !== "transfer"} c={color} style={{ fontFamily: "Inter_600SemiBold" }} />
        </View>
      </View>
    </Press>
  );
}

const PALETTE = ["#E8C36A", "#FF9F0A", "#BF5AF2", "#30B0C7", "#FF6B3D", "#5E5CE6", "#34C759"];

/** "In hand ₹84,750: mine ₹61,350 · Shop ₹18,000 · Akbar ₹5,400" as one bar. */
export function WhoseBar({ accounts, bal }: { accounts: Account[]; bal: Record<string, number> }) {
  const th = useTheme();
  const hide = usePrivacy((s) => s.hide);
  const w = whoseMoney(accounts, bal);
  const parts = [{ name: "Mine", amount: Math.max(0, w.mine), color: th.accent }, ...w.others.slice(0, 5).map((o, i) => ({ name: o.account.name, amount: o.amount, color: PALETTE[(i + 1) % PALETTE.length] }))];
  const total = parts.reduce((s, p) => s + p.amount, 0) || 1;
  if (w.others.length === 0) return null;
  return (
    <View style={{ marginTop: space.l }}>
      <View style={{ flexDirection: "row", height: 8, borderRadius: 4, overflow: "hidden", gap: 2 }}>
        {parts.map((p) => (p.amount > 0 ? <View key={p.name} style={{ flex: p.amount / total, backgroundColor: p.color }} /> : null))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 10 }}>
        {parts.map((p) => (
          <View key={p.name} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: p.color }} />
            <T v="footnote" c="label2">{p.name}</T>
            <T v="footnote" num style={{ fontFamily: "Inter_600SemiBold" }}>{hide ? "••••" : rupees(p.amount)}</T>
          </View>
        ))}
      </View>
    </View>
  );
}

export function PlaceTile({ a, value, onPress, width = 132 }: { a: Account; value: number; onPress?: () => void; width?: number }) {
  const th = useTheme();
  const k = kindOf(a.kind);
  const tint = a.color || k.tint;
  return (
    <Press testID={`place-${a.name}`} onPress={onPress ?? (() => router.push({ pathname: "/page/[id]", params: { id: a.id } }))} scaleTo={0.96}
      style={{ width, height: 86, paddingHorizontal: 12, paddingVertical: 12, borderRadius: radius.l, borderCurve: "continuous", backgroundColor: th.surface, justifyContent: "space-between" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
        <View style={{ width: 26, height: 26, borderRadius: 9, backgroundColor: tint + "22", alignItems: "center", justifyContent: "center" }}>
          <Icon name={KIND_ICON[a.kind]} size={16} color={tint} weight="duotone" />
        </View>
        <T v="footnote" c="label2" lines={1} style={{ flex: 1 }}>{a.name}</T>
      </View>
      <Amount value={value} v="headline" c={value < 0 ? "red" : "label"} short={Math.abs(value) >= 1e5} style={{ letterSpacing: -0.3 }} />
    </Press>
  );
}
