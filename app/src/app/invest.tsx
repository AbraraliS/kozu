// Investments: everything you hold, where it sits, what you put in and what it is worth now.
import { friendlyError } from "../lib/errors";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn } from "react-native-reanimated";
import { useHoldings } from "../lib/hooks";
import { TYPE_INFO, earned, typeLabel, holdingValue, investedSoFar, maturingSoon, summary, yearlyAll, type Holding, type HoldingType } from "../lib/invest";
import { fetchPrices } from "../lib/prices";
import { today } from "../lib/money";
import { useVault } from "../lib/vault";
import { Icon } from "../ui/Icon";
import { Fold, Notice } from "../ui/glassy";
import { Amount, Button, Card, Empty, IconButton, Press, Row, Segmented, T, haptic, rupees, usePrivacy } from "../ui/kit";
import { hiddenMoney } from "../lib/currency";
import { Logo } from "../ui/Logo";
import { shortDay } from "../ui/DateField";
import { toast } from "../ui/toast";
import { Page } from "../ui/Page";
import { font, radius, space, useTheme } from "../ui/theme";
import { Fab } from "../ui/Screen";

export default function Invest() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const list = useHoldings();
  const hide = usePrivacy((s) => s.hide);
  const day = today();
  const s = useMemo(() => summary(list, day), [list, day]);
  const [by, setBy] = useState<"type" | "where">("type");
  const [busy, setBusy] = useState(false);
  const soon = maturingSoon(list, day);
  const inHand = list.reduce((n, h) => n + earned(h).total, 0);
  const aYear = useMemo(() => yearlyAll(list, day), [list, day]);
  const closed = list.filter((h) => h.closed);
  const priced = list.some((h) => !h.closed && h.code && TYPE_INFO[h.asset].priced);
  const last = Math.max(0, ...list.map((h) => h.priceAt || 0));

  const update = async () => {
    setBusy(true);
    try {
      const { prices, failed } = await fetchPrices(list);
      const now = Date.now();
      const changed = list.filter((h) => prices[h.id]).map((h) => ({ ...h, price: prices[h.id], priceAt: now }));
      if (changed.length) await useVault.getState().putMany("holding", changed as any);
      haptic.success();
      toast(failed.length ? `Updated ${changed.length}. Could not read: ${failed.slice(0, 3).join(", ")}` : `Prices updated (${changed.length})`, failed.length ? { error: true } : undefined);
    } catch (e: any) {
      toast(friendlyError(e, "No internet"), { error: true });
    } finally {
      setBusy(false);
    }
  };

  const groups = by === "type" ? s.byType : s.byWhere;
  const n = (v: number) => (hide ? hiddenMoney() : rupees(v));

  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <T v="headline" center style={{ flex: 1 }}>Investments</T>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 120, width: "100%", maxWidth: 760, alignSelf: "center" }}>
        {!list.length ? (
          <Card>
            <Empty icon="chart" title="Track what you invest" sub="Shares, funds, deposits, gold and crypto in one place."
              action="Add investment" onAction={() => router.push("/holding")} />
          </Card>
        ) : (
          <>
            <Card>
              <T v="footnote" c="label2">Worth now</T>
              <Amount testID="invest-current" value={s.current} v="hero" roll />
              <View style={{ flexDirection: "row", marginTop: space.m, gap: space.l }}>
                <View style={{ flex: 1 }}>
                  <T v="caption" c="label2">Put in</T>
                  <T v="headline">{n(s.invested)}</T>
                </View>
                <View style={{ flex: 1 }}>
                  <T v="caption" c="label2">Gain</T>
                  <T v="headline" style={{ color: s.gain >= 0 ? t.green : t.red }}>{hide ? "••" : `${s.gain >= 0 ? "+" : "−"}${rupees(Math.abs(s.gain))}`} <T v="footnote" style={{ color: s.gain >= 0 ? t.green : t.red }}>{hide ? "" : `${s.pct >= 0 ? "+" : ""}${s.pct.toFixed(1)}%`}</T></T>
                </View>
              </View>
              {inHand || aYear !== undefined ? (
                <View style={{ flexDirection: "row", marginTop: space.m, gap: space.l }}>
                  {inHand ? <View style={{ flex: 1 }}>
                    <T v="caption" c="label2">Sold and paid out</T>
                    <T testID="invest-earned" v="headline" style={{ color: inHand >= 0 ? t.green : t.red }}>{hide ? "••" : `${inHand >= 0 ? "+" : "−"}${rupees(Math.abs(inHand))}`}</T>
                  </View> : null}
                  {aYear !== undefined ? <View style={{ flex: 1 }}>
                    <T v="caption" c="label2">Return a year</T>
                    <T testID="invest-year" v="headline" style={{ color: aYear >= 0 ? t.green : t.red }}>{hide ? "••" : `${aYear >= 0 ? "+" : "−"}${Math.abs(aYear).toFixed(1)}%`}</T>
                  </View> : null}
                </View>
              ) : null}
              {/* Allocation bar */}
              <View style={{ flexDirection: "row", height: 10, borderRadius: 5, overflow: "hidden", marginTop: space.l, backgroundColor: t.fill }}>
                {s.byType.map((g) => <View key={g.key} style={{ flex: Math.max(0.01, g.current), backgroundColor: TYPE_INFO[g.key as HoldingType].color }} />)}
              </View>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 10 }}>
                {s.byType.map((g) => (
                  <View key={g.key} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: TYPE_INFO[g.key as HoldingType].color }} />
                    <T v="caption" c="label2">{typeLabel(g.key as HoldingType)} {s.current ? Math.round((g.current / s.current) * 100) : 0}%</T>
                  </View>
                ))}
              </View>
              {priced ? (
                <View style={{ flexDirection: "row", alignItems: "center", marginTop: space.l, gap: 10 }}>
                  <T v="footnote" c="label3" style={{ flex: 1 }}>{last ? `Prices from ${new Date(last).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "Prices not read yet"}</T>
                  {busy ? <Logo size={28} loading shadow={false} /> : <Button testID="prices" title="Update prices" icon="sync" small kind="secondary" onPress={update} />}
                </View>
              ) : null}
            </Card>

            {soon.length ? (
              <Notice icon="calendar" style={{ marginTop: space.m }} onPress={() => router.push({ pathname: "/holding", params: { id: soon[0].id } })}>{`${soon[0].name} matures on ${shortDay(soon[0].maturity!)}`}</Notice>
            ) : null}

            <View style={{ marginTop: space.l, marginBottom: space.m }}>
              <Segmented value={by} options={[["type", "By type"], ["where", "By account"]]} onChange={setBy} />
            </View>
            {groups.map((g) => (
              <Animated.View key={g.key} entering={FadeIn.duration(160)} style={{ marginBottom: space.m }}>
                <View style={{ flexDirection: "row", alignItems: "baseline", paddingHorizontal: 4, marginBottom: 6 }}>
                  <T v="headline" style={{ flex: 1 }}>{by === "type" ? typeLabel(g.key as HoldingType) : g.key}</T>
                  <T v="footnote" style={{ color: g.gain >= 0 ? t.green : t.red }}>{hide ? "" : `${g.gain >= 0 ? "+" : "−"}${rupees(Math.abs(g.gain))}`}</T>
                </View>
                <Card pad={false}>
                  {g.items.map((h, i) => <HoldingRow key={h.id} h={h} day={day} hide={hide} last={i === g.items.length - 1} sub={by === "type" ? h.where : typeLabel(h.asset)} />)}
                </Card>
              </Animated.View>
            ))}
            {closed.length ? (
              <Fold testID="closed-toggle" title="Closed" count={closed.length}>
                <Card pad={false}>
                  {closed.map((h, i) => {
                    const e = earned(h).total;
                    return <Row key={h.id} testID={`closed-${h.name}`} icon="checkCircle" tint={t.label3} title={h.name} sub={h.where || typeLabel(h.asset)} last={i === closed.length - 1}
                      right={e && !hide ? `${e > 0 ? "+" : "−"}${rupees(Math.abs(e))}` : undefined} rightColor={e >= 0 ? "green" : "red"} onPress={() => router.push({ pathname: "/holding", params: { id: h.id } })} />;
                  })}
                </Card>
              </Fold>
            ) : null}
            {list.some((h) => h.code && (h.asset === "mf" || h.asset === "crypto")) ? <T v="footnote" c="label3" style={{ marginTop: space.s, marginHorizontal: 4 }}>Update sends fund codes to mfapi.in, and coin names and your currency to CoinGecko. Never your amounts.</T> : null}
          </>
        )}
      </ScrollView>
      {list.length ? <Fab testID="holding-add" label="Add investment" onPress={() => router.push("/holding")} /> : null}
    </Page>
  );
}

function HoldingRow({ h, day, hide, last, sub }: { h: Holding; day: string; hide: boolean; last: boolean; sub?: string }) {
  const t = useTheme();
  const info = TYPE_INFO[h.asset];
  const cur = holdingValue(h, day);
  const inv = investedSoFar(h, day);
  const g = cur - inv;
  return (
    <Press testID={`holding-${h.name}`} onPress={() => router.push({ pathname: "/holding", params: { id: h.id } })} scaleTo={0.99}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: space.l, paddingVertical: 12, borderBottomWidth: last ? 0 : 0.5, borderColor: t.sep }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: info.color + "22", alignItems: "center", justifyContent: "center" }}>
        <Icon name={info.icon as any} size={18} color={info.color} weight="duotone" />
      </View>
      <View style={{ flex: 1 }}>
        <T v="callout" lines={1}>{h.name}</T>
        <T v="caption" c="label2" lines={1}>{[sub, h.units ? `${h.units} ${h.asset === "stock" ? (h.units === 1 ? "share" : "shares") : h.asset === "crypto" ? "coins" : h.units === 1 ? "unit" : "units"}` : "", h.rate ? `${h.rate}%` : ""].filter(Boolean).join(" · ")}</T>
      </View>
      <View style={{ alignItems: "flex-end" }}>
        <T v="callout" style={{ fontFamily: font.semibold }}>{hide ? hiddenMoney() : rupees(cur)}</T>
        <T v="caption" style={{ color: g >= 0 ? t.green : t.red }}>{hide ? "" : `${g >= 0 ? "+" : "−"}${rupees(Math.abs(g))}`}</T>
      </View>
    </Press>
  );
}
