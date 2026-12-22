// One IPO: every demat it was applied from, with one-tap actions. The khata follows by itself.
import { router, useLocalSearchParams } from "expo-router";
import { View, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { STAGE, Stat, appLine, askFor, tintOf, useMoney } from "../../features/ipo";
import { friendlyError } from "../../lib/errors";
import { calc, ipoTotals, noneAllotted, patchApp, setResult, stageOf, type Ipo, type IpoApp } from "../../lib/ipo";
import { removeIpo, saveIpo } from "../../lib/ipoStore";
import { today } from "../../lib/money";
import { useVault } from "../../lib/vault";
import { shortDay } from "../../ui/DateField";
import { Amount, Bubble, Button, Card, Empty, IconButton, Press, T, haptic } from "../../ui/kit";
import { openMenu } from "../../ui/menu";
import { toast } from "../../ui/toast";
import { Page } from "../../ui/Page";
import { space, useTheme } from "../../ui/theme";

export default function IpoPage() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const money = useMoney();
  const { id } = useLocalSearchParams<{ id: string }>();
  const ipo = useVault((s) => s.data.ipo[id] as unknown as Ipo | undefined);

  const bar = (title: string, right?: React.ReactNode) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
      <IconButton icon="back" label="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/ipo"))} />
      <T v="headline" center lines={1} style={{ flex: 1 }}>{title}</T>
      {right || <View style={{ width: 40 }} />}
    </View>
  );
  if (!ipo) return <Page>{bar("IPO")}<Empty icon="invest" title="This IPO is not here" sub="It may have been deleted. Look in the recycle bin." /></Page>;

  /** Save a change with a haptic and a way back. */
  const apply = async (next: Ipo, said: string) => {
    haptic.success();
    try {
      await saveIpo(next);
      toast(said, { action: { label: "Undo", run: () => { saveIpo(ipo).catch(() => {}); } } });
    } catch (e) { toast(friendlyError(e, "Could not save. Try again."), { error: true }); }
  };
  const step = (kind: "sell" | "got" | "allot", a: IpoApp, item?: string) => router.push({ pathname: "/ipo-step", params: { id: ipo.id, app: a.id, kind, ...(item ? { item } : {}) } });
  const got = (a: IpoApp, lots: number) => apply(setResult(ipo, a.id, lots * ipo.lot, today()), `${a.name}: ${lots * ipo.lot} shares`);
  const allotted = (a: IpoApp) => {
    if (a.lots === 1) return got(a, 1);
    openMenu({ title: "How many lots came?", items: [
      { label: "1 lot", icon: "check", onPress: () => got(a, 1) },
      { label: `All ${a.lots} lots`, icon: "check", onPress: () => got(a, a.lots) },
      { label: "Another number", icon: "edit", onPress: () => step("allot", a) },
    ] });
  };
  const more = (a: IpoApp) => openMenu({ title: a.name, sub: a.broker, items: [
    ...(a.result ? [{ label: "Change the result", icon: "undo" as const, onPress: () => apply(patchApp(ipo, a.id, { result: undefined, shares: undefined, resultOn: undefined, sells: undefined }), "Waiting again") }] : []),
    ...(!a.mine ? [{ label: "Part of the money came", icon: "in" as const, onPress: () => step("got", a) }] : []),
    { label: "Edit", icon: "edit" as const, onPress: () => router.push({ pathname: "/ipo-edit", params: { id: ipo.id } }) },
  ] });
  const del = () => openMenu({ title: `Delete ${ipo.name}?`, sub: "Its khata entries go too.", items: [{ label: "Delete", icon: "trash", danger: true, onPress: async () => {
    try {
      const undo = await removeIpo(ipo.id);
      toast("IPO deleted", { action: { label: "Undo", run: () => { undo().catch(() => {}); } } });
      router.canGoBack() ? router.back() : router.replace("/ipo");
    } catch (e) { toast(friendlyError(e), { error: true }); }
  } }] });

  const sum = ipoTotals([ipo]);
  const waiting = ipo.apps.filter((a) => !a.result);
  const out = sum.blocked + sum.withThem;
  const dates = [ipo.closeOn && `Closes ${shortDay(ipo.closeOn)}`, ipo.allotOn && `Allotment ${shortDay(ipo.allotOn)}`, ipo.listOn && `Lists ${shortDay(ipo.listOn)}`].filter(Boolean).join(" · ");
  return (
    <Page>
      {bar(ipo.name, <IconButton testID="ipo-more" icon="more" label="More" onPress={() => openMenu({ title: ipo.name, items: [
        { label: "Edit", icon: "edit", onPress: () => router.push({ pathname: "/ipo-edit", params: { id: ipo.id } }) },
        { label: "Delete", icon: "trash", danger: true, onPress: del },
      ] })} />)}
      <ScrollView testID="ipo-page" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 40, gap: space.m, width: "100%", maxWidth: 760, alignSelf: "center" }}>
        <Card>
          <T v="footnote" c="label2">{waiting.length === ipo.apps.length ? "Applied for" : "My profit"}</T>
          <Amount testID="ipo-total" value={waiting.length === ipo.apps.length ? out : sum.profit} v="hero" roll />
          <T v="footnote" c="label2" style={{ marginTop: 2 }}>{money(ipo.price)} a share · {ipo.lot} in a lot</T>
          {dates ? <T v="footnote" c="label2" style={{ marginTop: 2 }}>{dates}</T> : null}
          {waiting.length < ipo.apps.length && (out || sum.due || sum.paper) ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.m, marginTop: space.l }}>
              {out ? <Stat label="Still waiting" value={money(out)} /> : null}
              {sum.due ? <Stat label="To come back" value={money(sum.due)} color={t.orange} /> : null}
              {sum.paper ? <Stat label="Not sold yet" value={money(sum.paper, true)} color={sum.paper > 0 ? t.green : t.red} /> : null}
            </View>
          ) : null}
        </Card>
        {waiting.length > 1 ? (
          <Button testID="ipo-none" title={waiting.length === ipo.apps.length ? "None allotted" : "The rest got none"} icon="close" kind="secondary" small onPress={() => apply(noneAllotted(ipo, today()), "Marked not allotted")} />
        ) : null}
        {ipo.apps.map((a) => {
          const st = stageOf(ipo, a);
          const c = calc(ipo, a);
          return (
            <Card key={a.id} testID={`ipo-app-${a.name}`}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.m }}>
                <Bubble icon={STAGE[st].icon} tint={tintOf(t, st)} size={38} />
                <View style={{ flex: 1 }}>
                  <T v="callout" lines={1}>{a.name}{a.lots > 1 ? ` · ${a.lots} lots` : ""}</T>
                  <T v="footnote" c="label2" lines={2}>{appLine(ipo, a, money)}</T>
                </View>
                {c.sold ? <T v="callout" num c={c.profit > 0 ? "green" : c.profit < 0 ? "red" : "label2"}>{money(c.profit, true)}</T> : null}
                <IconButton icon="more" label={`More for ${a.name}`} size={36} onPress={() => more(a)} />
              </View>
              {st !== "done" ? (
                <View style={{ flexDirection: "row", gap: 8, marginTop: space.m }}>
                  {st === "applied" ? (
                    <>
                      <Button testID={`allotted-${a.name}`} title="Allotted" icon="check" small style={{ flex: 1 }} onPress={() => allotted(a)} />
                      <Button testID={`not-allotted-${a.name}`} title="Not allotted" kind="secondary" small style={{ flex: 1 }} onPress={() => apply(setResult(ipo, a.id, 0, today()), `${a.name}: not allotted`)} />
                    </>
                  ) : null}
                  {st === "holding" ? <Button testID={`sold-${a.name}`} title="Sold" icon="out" small style={{ flex: 1 }} onPress={() => step("sell", a)} /> : null}
                  {c.due > 0.005 ? (
                    <>
                      <Button testID={`back-${a.name}`} title="Money is back" icon="in" small kind={st === "holding" ? "secondary" : "primary"} style={{ flex: 1 }}
                        onPress={() => apply(patchApp(ipo, a.id, { got: [...(a.got || []), { id: `g${Date.now().toString(36)}`, date: today(), amount: c.due }] }), `${money(c.due)} from ${a.name}`)} />
                      {st === "collect" ? <IconButton icon="send" label={`Remind ${a.name}`} onPress={() => askFor(a.name, c.due, [ipo.name])} /> : null}
                    </>
                  ) : null}
                </View>
              ) : null}
              {a.sells?.length || a.got?.length ? (
                <View style={{ marginTop: space.s }}>
                  {(a.sells || []).map((s) => <Line key={s.id} label={`${shortDay(s.date)} · Sold ${s.shares} at ${money(s.price)}`} value={money(s.shares * s.price - (s.charges || 0))} onPress={() => step("sell", a, s.id)} />)}
                  {c.holderCut ? <Line label={`${a.name}'s share`} value={money(-c.holderCut)} /> : null}
                  {(a.got || []).map((g) => <Line key={g.id} label={`${shortDay(g.date)} · Came back`} value={money(g.amount)} onPress={() => step("got", a, g.id)} />)}
                </View>
              ) : null}
            </Card>
          );
        })}
        {ipo.note ? <T v="footnote" c="label2" style={{ marginHorizontal: 4 }}>{ipo.note}</T> : null}
        <T v="footnote" c="label3" style={{ marginHorizontal: 4 }}>{ipo.book === false ? "Only tracked here, not in your khata." : "Your khata is updated by itself."}</T>
      </ScrollView>
    </Page>
  );
}

function Line({ label, value, onPress }: { label: string; value: string; onPress?: () => void }) {
  return (
    <Press disabled={!onPress} onPress={onPress} scaleTo={0.99} accessibilityRole={onPress ? "button" : undefined} accessibilityLabel={`${label}, ${value}`} style={{ minHeight: onPress ? 44 : 32, flexDirection: "row", alignItems: "center", gap: 8 }}>
      <T v="footnote" c="label2" style={{ flex: 1 }}>{label}</T>
      <T v="footnote" num>{value}</T>
    </Press>
  );
}
