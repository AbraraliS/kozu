// One IPO: every demat it was applied from, with one-tap actions. The khata follows by itself.
import { router, useLocalSearchParams } from "expo-router";
import { Linking, View, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { STAGE, Stat, appLine, askFor, tintOf, useMoney } from "../../features/ipo";
import { friendlyError } from "../../lib/errors";
import { copySecret } from "../../lib/clip";
import { useAccounts, useSettings } from "../../lib/hooks";
import { DEMAT_IDS, calc, effects, ipoTotals, noBank, noneAllotted, patchApp, planTxns, setResult, stageOf, type Ipo, type IpoApp } from "../../lib/ipo";
import { REGISTRARS, dropHint, liveHints, type IpoHint } from "../../lib/ipohints";
import { removeIpo, saveIpo } from "../../lib/ipoStore";
import { isLiquid, today } from "../../lib/money";
import { away, useVault } from "../../lib/vault";
import { shortDay } from "../../ui/DateField";
import { Amount, Bubble, Button, Card, Empty, IconButton, Press, Row, Section, T, haptic } from "../../ui/kit";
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

  const accounts = useAccounts();
  const demats = useSettings().demats || [];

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
  const idsOf = (a: IpoApp) => demats.find((d) => d.id === a.demat)?.ids;
  const more = (a: IpoApp) => openMenu({ title: a.name, sub: a.broker, items: [
    ...DEMAT_IDS.filter((x) => idsOf(a)?.[x.key]).map((x) => ({ label: `Copy ${x.label}`, icon: "copy" as const, onPress: () => { copySecret(x.label, idsOf(a)![x.key]!).catch(() => {}); } })),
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

  /** The registrar's own page; the PAN is typed there. Kozu remembers which one this IPO uses. */
  const openPage = (id_: string) => {
    const r = REGISTRARS.find((x) => x.id === id_);
    if (!r) return;
    if (ipo.registrar !== id_) saveIpo({ ...ipo, registrar: id_ }).catch(() => {});
    away(() => Linking.openURL(r.url)).catch(() => toast("Could not open the page", { error: true }));
  };
  const pickPage = () => openMenu({ title: "Who is the registrar?", sub: "It is named in your application message.", items: REGISTRARS.map((r) => ({ label: r.name, icon: "globe" as const, onPress: () => openPage(r.id) })) });
  const check = () => {
    const go = () => (ipo.registrar ? openPage(ipo.registrar) : pickPage());
    const withPan = ipo.apps.filter((a) => !a.result && idsOf(a)?.pan);
    if (!withPan.length) return go();
    openMenu({ title: "Copy whose PAN?", sub: "Paste it on the registrar's page.", items: [
      ...withPan.map((a) => ({ label: a.name, icon: "copy" as const, onPress: () => { copySecret("PAN", idsOf(a)!.pan!).then((ok) => { if (ok) go(); }).catch(() => {}); } })),
      { label: "Open without copying", icon: "globe" as const, onPress: go },
    ] });
  };
  const useHint = (h: IpoHint, a: IpoApp) => apply(dropHint(setResult(ipo, a.id, h.result === "yes" ? h.shares || ipo.lot * a.lots : 0, today()), h.id), h.result === "yes" ? `${a.name}: ${h.shares || ipo.lot * a.lots} shares` : `${a.name}: not allotted`);
  const takeHint = (h: IpoHint) => {
    const open = ipo.apps.filter((a) => !a.result);
    const one = open.find((a) => a.id === h.app) || (open.length === 1 ? open[0] : undefined);
    if (one) return useHint(h, one);
    openMenu({ title: "Which demat?", items: open.map((a) => ({ label: a.name, icon: "person" as const, onPress: () => useHint(h, a) })) });
  };
  const hints = liveHints(ipo);
  const plan = planTxns(ipo);
  const nameOf = (pid?: string) => accounts.find((x) => x.id === pid)?.name;
  const moved = effects(plan);
  const lost = noBank(ipo, (x) => accounts.some((a) => a.id === x));
  const fixBank = () => openMenu({ title: "Which bank was used?", items: accounts.filter((x) => isLiquid(x) && x.kind !== "cash" && !x.archived).map((b) => ({ label: b.name, icon: "bank" as const,
    onPress: () => apply({ ...ipo, apps: ipo.apps.map((a) => (lost.some((l) => l.id === a.id) ? { ...a, bank: b.id } : a)) }, `Using ${b.name}`) })) });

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
        {hints.map((h) => {
          const who = ipo.apps.find((a) => a.id === h.app)?.name;
          return (
            <Card key={h.id} testID="ipo-hint">
              <T v="callout">{h.result === "yes" ? `Looks allotted${h.shares ? `: ${h.shares} shares` : ""}` : "Looks not allotted"}</T>
              <T v="footnote" c="label2" style={{ marginTop: 2 }}>{[who, "From a message on this phone"].filter(Boolean).join(" · ")}</T>
              <View style={{ flexDirection: "row", gap: 8, marginTop: space.m }}>
                <Button testID="hint-yes" title="Mark it" icon="check" small style={{ flex: 1 }} onPress={() => takeHint(h)} />
                <Button testID="hint-no" title="Not this" kind="secondary" small style={{ flex: 1 }} onPress={() => { haptic.tap(); saveIpo(dropHint(ipo, h.id)).catch(() => {}); }} />
              </View>
            </Card>
          );
        })}
        {lost.length ? (
          <Card pad={false}>
            <Row testID="ipo-no-bank" icon="bank" tint={t.orange} title="Pick the bank" sub={`Not in your khata yet: ${lost.map((a) => a.name).join(", ")}`} chevron last onPress={fixBank} />
          </Card>
        ) : null}
        {waiting.length ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button testID="ipo-check" title="Check allotment" icon="globe" kind="secondary" small style={{ flex: 1 }} onPress={check} />
            {ipo.registrar ? <IconButton icon="edit" label="Change the registrar" size={44} onPress={pickPage} /> : null}
          </View>
        ) : null}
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
        {plan.length ? (
          <Section title="In your accounts">
            <Card testID="ipo-moves">
              {plan.map((p) => (
                <View key={p.ipoKey} accessible accessibilityLabel={`${shortDay(p.date)}, ${nameOf(p.from) || p.category} to ${nameOf(p.to) || p.category}, ${money(p.amount)}`} style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <T v="footnote" lines={1}>{nameOf(p.from) || p.category || "Outside"} → {nameOf(p.to) || p.category || "Outside"}</T>
                    <T v="caption" c="label3">{shortDay(p.date)}</T>
                  </View>
                  <T v="footnote" num c={p.kind === "income" ? "green" : p.kind === "expense" ? "red" : "label"}>{money(p.amount)}</T>
                </View>
              ))}
              {moved.length ? (
                <View style={{ borderTopWidth: 0.5, borderColor: t.sep, marginTop: 6, paddingTop: 10, gap: 6 }}>
                  {moved.map((m) => (
                    <View key={m.page} style={{ flexDirection: "row" }}>
                      <T v="callout" lines={1} style={{ flex: 1 }}>{nameOf(m.page) || "IPO shares"}</T>
                      <T testID={`moved-${nameOf(m.page)}`} v="callout" num c={m.change > 0 ? "green" : "red"}>{money(m.change, true)}</T>
                    </View>
                  ))}
                </View>
              ) : null}
            </Card>
          </Section>
        ) : null}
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
