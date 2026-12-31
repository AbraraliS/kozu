// Every spend on every card, from the statements: search it, or look month by month. Only what is on screen is drawn.
import { useDeferredValue, useMemo, useState } from "react";
import { SectionList, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Paise, ShopSheet, useInr } from "../features/bills";
import { bankOf, type Bill } from "../lib/bills";
import { allSpends, findSpends, repeating, totalOf, type Spend } from "../lib/cardspends";
import { useSettings } from "../lib/hooks";
import { useVault } from "../lib/vault";
import { shortDay } from "../ui/DateField";
import { Fold } from "../ui/glassy";
import { catIcon, Icon } from "../ui/Icon";
import { Card, Row, T } from "../ui/kit";
import { Page } from "../ui/Page";
import { NavHeader } from "../ui/Screen";
import { font, radius, space, useTheme } from "../ui/theme";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export default function Spends() {
  const t = useTheme(), insets = useSafeAreaInsets(), inr = useInr();
  const bills = useVault((s) => s.data.bill), rules = useSettings().rules;
  const all = useMemo(() => allSpends(Object.values(bills) as unknown as Bill[], rules), [bills, rules]);
  const [q, setQ] = useState(""), typed = useDeferredValue(q), [open, setOpen] = useState<Spend | null>(null);
  const list = useMemo(() => findSpends(all, typed), [all, typed]), again = useMemo(() => repeating(all), [all]);
  const sections = useMemo(() => {
    const m = new Map<string, Spend[]>();
    for (const s of list) { const k = s.day.slice(0, 7), l = m.get(k); if (l) l.push(s); else m.set(k, [s]); }
    return [...m].map(([key, data]) => ({ key, title: `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`, total: totalOf(data), data }));
  }, [list]);
  return (
    <Page>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: space.l, gap: space.m, paddingBottom: space.s }}>
        <NavHeader title="Every card spend" />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: t.fill }}>
          <Icon name="search" size={18} color={t.label3} />
          <TextInput testID="spends-find" value={q} onChangeText={setQ} placeholder="Shop, category, card or amount" placeholderTextColor={t.label3} autoCorrect={false} returnKeyType="search" style={{ flex: 1, color: t.label, fontFamily: font.regular, fontSize: 16, padding: 0 }} />
        </View>
      </View>
      <SectionList testID="spends" sections={sections} keyExtractor={(s) => s.id} keyboardShouldPersistTaps="handled" stickySectionHeadersEnabled={false} initialNumToRender={14} maxToRenderPerBatch={14} windowSize={7} showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: insets.bottom + 40 }}
        ListHeaderComponent={typed.trim() ? <T v="footnote" c="label2" style={{ marginLeft: 4, marginTop: 4 }}>{list.length ? `${list.length} found · ${inr(totalOf(list))}` : ""}</T>
          : again.length ? <Fold title="Every month" count={again.length}><Card pad={false}>{again.map((r, i) => <Row key={r.name} last={i === again.length - 1} icon={catIcon("expense", r.cat)} title={r.name} sub={`Last on ${shortDay(r.day)}`} right={<Paise p={r.a} />} />)}</Card></Fold> : undefined}
        ListEmptyComponent={<T v="sub" c="label2" center style={{ marginTop: 48 }}>{typed.trim() ? "Nothing found. Try a shorter word." : "Open a statement and its spends show here."}</T>}
        renderSectionHeader={({ section }) => (
          <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: space.xl, marginBottom: space.s, paddingHorizontal: 4 }}><T v="headline">{section.title}</T><Paise p={section.total} v="footnote" c="label2" /></View>
        )}
        renderItem={({ item: s, index, section }) => {
          const last = index === section.data.length - 1;
          return (
            <View style={{ backgroundColor: t.surface, borderTopLeftRadius: index ? 0 : radius.l, borderTopRightRadius: index ? 0 : radius.l, borderBottomLeftRadius: last ? radius.l : 0, borderBottomRightRadius: last ? radius.l : 0 }}>
              <Row last={last} icon={s.a < 0 ? "refund" : catIcon("expense", s.cat)} tint={s.a < 0 ? t.green : t.accent} title={s.name} sub={`${shortDay(s.day)} · ${bankOf(s.bank).name} ··${s.last4}`} right={<Paise p={Math.abs(s.a)} sign={s.a < 0} c={s.a < 0 ? "green" : "label"} />} onPress={() => setOpen(s)} />
            </View>
          );
        }} />
      {open ? <ShopSheet l={open} onClose={() => setOpen(null)} /> : null}
    </Page>
  );
}
