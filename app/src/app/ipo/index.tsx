// IPOs: what they earned, where the money is now, what needs doing, and every IPO applied for.
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { STAGE, STAGE_TITLE, Stat, askFor, confirmDelete, resultLine, shareIpoCsv, tintOf, useMoney } from "../../features/ipo";
import { useIpos, useSettings } from "../../lib/hooks";
import { liveHints } from "../../lib/ipohints";
import { byDemat, byStage, collectFrom, dematWord, fyOf, fysOf, ipoDay, ipoStage, ipoTotals, nextSteps, type Ipo } from "../../lib/ipo";
import { openMenu } from "../../ui/menu";
import { today } from "../../lib/money";
import { shortDay } from "../../ui/DateField";
import { Avatar } from "../../ui/glassy";
import { Amount, Card, Chip, Empty, IconButton, Row, Section, T } from "../../ui/kit";
import { Fab } from "../../ui/Screen";
import { Page } from "../../ui/Page";
import { space, useTheme } from "../../ui/theme";

export default function Ipos() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const money = useMoney();
  const all = useIpos();
  const day = today();
  const years = useMemo(() => fysOf(all), [all]);
  const [fy, setFy] = useState<string | undefined>();
  const list = useMemo(() => (fy ? all.filter((i) => ipoDay(i) && fyOf(ipoDay(i)) === fy) : all), [all, fy]);
  const sum = useMemo(() => ipoTotals(list), [list]);
  // Money out and things to do are about now, whichever year is picked.
  const now = useMemo(() => ipoTotals(all), [all]);
  const people = useMemo(() => collectFrom(all), [all]);
  const steps = useMemo(() => nextSteps(all, day).filter((s) => s.kind !== "collect"), [all, day]);
  const saved = useSettings().demats || [];
  // Every saved demat, with how it did; ones removed since still show if they applied.
  const demats = useMemo(() => {
    const done = byDemat(list);
    return [...done, ...saved.filter((d) => !done.some((x) => x.demat === d.id)).map((d) => ({ demat: d.id, name: d.name, broker: d.broker, applied: 0, allotted: 0, profit: 0 }))];
  }, [list, saved]);
  const sections = useMemo(() => byStage(list, ipoStage), [list]);
  const [allDone, setAllDone] = useState(false);
  const openIpo = (id: string) => router.push({ pathname: "/ipo/[id]", params: { id } });
  const quick = (i: Ipo) => openMenu({ title: i.name, items: [
    { label: "Open", icon: "right", onPress: () => openIpo(i.id) },
    { label: "Edit", icon: "edit", onPress: () => router.push({ pathname: "/ipo-edit", params: { id: i.id } }) },
    { label: "Delete", icon: "trash", danger: true, onPress: () => confirmDelete(i) },
  ] });
  const STEP = { close: "Closes today. Approve every mandate", check: "Check the allotment", sell: "Listed. Sold it?", collect: "" };
  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <T v="headline" center style={{ flex: 1 }}>IPOs</T>
        {all.length ? <IconButton testID="ipo-share" icon="share" label="Share as a spreadsheet" onPress={() => shareIpoCsv(list)} /> : <View style={{ width: 40 }} />}
      </View>
      <ScrollView testID="ipos" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 120, width: "100%", maxWidth: 760, alignSelf: "center" }}>
        {!all.length ? (
          <Card>
            <Empty icon="invest" title="Track your IPOs" sub="Every account, result and profit in one place."
              action="Add an IPO" onAction={() => router.push("/ipo-edit")} />
          </Card>
        ) : (
          <>
            {years.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l, marginBottom: space.m }} contentContainerStyle={{ paddingHorizontal: space.l, gap: 8 }}>
                <Chip label="All years" active={!fy} onPress={() => setFy(undefined)} />
                {years.map((y) => <Chip key={y} label={y} active={fy === y} onPress={() => setFy(y)} />)}
              </ScrollView>
            ) : null}
            <Card>
              <T v="footnote" c="label2">My profit{fy ? ` in ${fy}` : ""}</T>
              <Amount testID="ipo-profit" value={sum.profit} v="hero" roll />
              <T v="footnote" c="label2" style={{ marginTop: 2 }}>
                {sum.decided ? `${sum.allotted} of ${sum.decided} allotted (${Math.round((sum.allotted / sum.decided) * 100)}%)` : `${sum.applied} applied`}
                {sum.paper ? ` · ${money(sum.paper, true)} not sold yet` : ""}
              </T>
              {now.blocked || now.withThem || now.due ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.m, marginTop: space.l }}>
                  {now.blocked ? <Stat label="Blocked in bank" value={money(now.blocked)} /> : null}
                  {now.withThem ? <Stat label="Sent to apply" value={money(now.withThem)} /> : null}
                  {now.due ? <Stat label="To come back" value={money(now.due)} color={t.orange} /> : null}
                </View>
              ) : null}
            </Card>

            {steps.length || people.length ? (
              <Section title="To do">
                <Card pad={false}>
                  {steps.map((s, i) => (
                    <Row key={s.kind + s.ipo} testID={`ipo-todo-${s.kind}`} icon={s.kind === "sell" ? "invest" : s.kind === "close" ? "bell" : "search"} tint={t.accent} title={s.name} sub={s.kind === "check" && all.some((i) => i.id === s.ipo && liveHints(i).length) ? "A message has the result" : STEP[s.kind]} chevron
                      last={!people.length && i === steps.length - 1} onPress={() => router.push({ pathname: "/ipo/[id]", params: { id: s.ipo } })} />
                  ))}
                  {people.map((p, i) => (
                    <Row key={p.page} icon="refund" tint={t.orange} title={`${p.name} to send ${money(p.amount)}`} sub={p.ipos.join(", ")} last={i === people.length - 1}
                      right={<IconButton icon="send" label={`Remind ${p.name}`} size={36} onPress={() => askFor(p.name, p.amount, p.ipos)} />} />
                  ))}
                </Card>
              </Section>
            ) : null}

            {sections.map((g) => {
              const items = g.stage === "done" && !allDone ? g.items.slice(0, 5) : g.items;
              return (
            <Section key={g.stage} title={STAGE_TITLE[g.stage]} action={items.length < g.items.length ? `All ${g.items.length}` : undefined} onAction={() => setAllDone(true)}>
              <Card pad={false}>
                {items.map((i, k) => {
                  const st = g.stage;
                  const c = ipoTotals([i]);
                  const day_ = ipoDay(i);
                  return (
                    <Row key={i.id} testID={`ipo-${i.name}`} icon={STAGE[st].icon} tint={tintOf(t, st)} title={i.name} sub={[shortDay(day_), resultLine(i)].filter(Boolean).join(" · ")}
                      right={c.profit ? money(c.profit, true) : c.blocked + c.withThem ? money(c.blocked + c.withThem) : undefined}
                      rightColor={c.profit > 0 ? "green" : c.profit < 0 ? "red" : "label2"} 
                      last={k === items.length - 1} onPress={() => openIpo(i.id)} onLongPress={() => quick(i)} />
                  );
                })}
              </Card>
            </Section>
              );
            })}

            <Section title={dematWord() === "demat" ? "Demats" : "Broker accounts"} action="Add" onAction={() => router.push("/demat")}>
              <Card pad={false}>
                {demats.map((d, i) => {
                  const live = saved.some((x) => x.id === d.demat);
                  return (
                    <Row key={d.demat} testID={`demat-row-${d.name}`} lead={<Avatar name={d.name} size={38} />} title={d.name} sub={[d.broker, d.applied ? `${d.allotted} of ${d.applied} allotted` : "Not used yet"].filter(Boolean).join(" · ")}
                      right={d.profit ? money(d.profit, true) : undefined} rightColor={d.profit > 0 ? "green" : "red"} last={i === demats.length - 1}
                      chevron={live} onPress={live ? () => router.push({ pathname: "/demat", params: { id: d.demat } }) : undefined} />
                  );
                })}
              </Card>
            </Section>
          </>
        )}
      </ScrollView>
      {all.length ? <Fab testID="ipo-add" label="Add an IPO" onPress={() => router.push("/ipo-edit")} /> : null}
    </Page>
  );
}
