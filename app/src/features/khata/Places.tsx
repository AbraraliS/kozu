// Khata › Places: investments, IPOs, goals, and every place money is kept. Hold a place to move it.
import { router } from "expo-router";
import { useMemo } from "react";
import { View } from "react-native";
import { goalState } from "../../lib/goals";
import { saveSettings, useSettings, type Settings } from "../../lib/hooks";
import type { ipoTotals } from "../../lib/ipo";
import { isParty, kindOf, today, type Account } from "../../lib/money";
import { reorder } from "../../lib/order";
import { Icon, KIND_ICON, type IconName } from "../../ui/Icon";
import { Amount, Card, Press, Row, T, haptic, rupees, usePrivacy } from "../../ui/kit";
import { MovableRows } from "../../ui/MovableRows";
import { font, space, useTheme } from "../../ui/theme";
import { toast } from "../../ui/toast";

/** "Bank" under "Bank" says nothing; "UPI / Wallet" under "UPI" neither. */
const sameWord = (label: string, name: string) => label.toLowerCase().split(/[^a-z]+/).includes(name.toLowerCase().trim());

export function Places({ live, bal, inv, ipo }: { live: Account[]; bal: Record<string, number>; inv: { count: number; current: number }; ipo: ReturnType<typeof ipoTotals> }) {
  const t = useTheme();
  const hide = usePrivacy((s) => s.hide);
  const settings: Settings = useSettings();
  // Same order as the place tiles on Today (hold and move there); pages not ordered yet keep their place.
  const order = settings.placeOrder || [];
  const places = useMemo(() => {
    const pos = new Map(order.map((id, i) => [id, i]));
    return live.filter((a) => !isParty(a)).map((a, i) => [a, i] as const)
      .sort(([x, i], [y, j]) => (pos.get(x.id) ?? 1e6 + i) - (pos.get(y.id) ?? 1e6 + j)).map(([a]) => a);
  }, [live, order]);
  const movePlace = (from: string, to: string) => {
    saveSettings({ placeOrder: reorder(places.map((a) => a.id), order, from, to) }).catch(() => toast("Could not save the order. Try again.", { error: true }));
  };
  const goals = (settings.goals || []).filter((g) => !g.done);
  const next = goals.map((g) => ({ g, s: goalState(g, bal, today()) })).sort((a, b) => b.s.share - a.s.share)[0];
  const ipoSub = !ipo.applied ? "Applications, allotment, profit" : hide ? `${ipo.applied} applied` : ipo.due ? `${rupees(ipo.due)} to come back`
    : `${ipo.allotted} of ${ipo.applied} allotted · ${ipo.profit < 0 ? "−" : "+"}${rupees(Math.abs(ipo.profit))}`;
  const link = (testID: string, icon: IconName, tint: string, title: string, sub: string, to: "/invest" | "/ipo" | "/goals", share?: number) => (
    <Press testID={testID} accessibilityRole="button" onPress={() => { haptic.tap(); router.push(to); }} scaleTo={0.98}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 20, backgroundColor: t.surface, boxShadow: t.rim }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: tint + "22", alignItems: "center", justifyContent: "center" }}><Icon name={icon} size={19} color={tint} weight="duotone" /></View>
      <View style={{ flex: 1 }}>
        <T v="callout">{title}</T>
        <T v="caption" c="label2" lines={1}>{sub}</T>
        {share != null ? <View style={{ height: 4, borderRadius: 2, marginTop: 6, backgroundColor: t.fill, overflow: "hidden" }}><View style={{ width: `${Math.round(share * 100)}%`, height: 4, backgroundColor: tint }} /></View> : null}
      </View>
      <Icon name="right" size={16} color={t.label3} />
    </Press>
  );
  return (
    <View style={{ marginTop: space.m, gap: 8 }}>
      {link("open-invest", "chart", t.green, "Investments", inv.count ? `${inv.count} holdings · ${hide ? "••" : rupees(inv.current)}` : "Shares, funds, FDs, crypto, gold", "/invest")}
      {link("open-ipo", "invest", t.accent, "IPOs", ipoSub, "/ipo")}
      {link("open-goals", "medal", t.gold, "Goals", next ? `${next.g.name} · ${Math.round(next.s.share * 100)}%${goals.length > 1 ? ` · ${goals.length - 1} more` : ""}` : "Save towards something", "/goals", next?.s.share)}
      <Card pad={false} style={{ marginTop: 4 }}>
        <MovableRows items={places} onMove={movePlace} render={(a, i) => (
          <Row key={a.id} testID={`page-${a.name}`} icon={KIND_ICON[a.kind]} tint={a.color || kindOf(a.kind).tint} title={a.name} sub={[sameWord(kindOf(a.kind).label, a.name) ? "" : kindOf(a.kind).label, a.holder ? `with ${a.holder}` : "", a.hideOnToday ? "Hidden on Today" : ""].filter(Boolean).join(" · ") || undefined}
              right={<Amount currency={a.currency} value={bal[a.id] || 0} c={(bal[a.id] || 0) < 0 ? "red" : "label"} style={{ fontFamily: font.semibold }} />} last={i === places.length - 1} chevron
              onPress={() => router.push({ pathname: "/page/[id]", params: { id: a.id } })} />
        )} />
      </Card>
      {places.length > 1 ? <T v="footnote" c="label2" style={{ marginHorizontal: 4 }}>Hold a place to move it.</T> : null}
    </View>
  );
}
