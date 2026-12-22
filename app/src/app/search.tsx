// Search everything: pages with their balances first (the thing people look for most), then entries,
// cards and passwords (names only), notes and investments. Tap a result to open it.
import { router } from "expo-router";
import { useDeferredValue, useMemo, useRef, useState, type ReactNode } from "react";
import { SectionList, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { typeOf, isSecretType } from "../lib/cards";
import { useBalances, useCards, useDiaries, useHoldings, useIpos, useNotes } from "../lib/hooks";
import { isParty, kindOf, type Account, type Txn } from "../lib/money";
import { resultLine } from "../features/ipo";
import { searchAll } from "../lib/search";
import { Icon, KIND_ICON } from "../ui/Icon";
import { Amount, IconButton, Press, T } from "../ui/kit";
import { EntryRow } from "../ui/money";
import { Page } from "../ui/Page";
import { font, radius, space, useTheme } from "../ui/theme";

const cardLabel = (c: Record<string, any>) => [c.owner ? `${c.owner}'s` : "", c.bank || c.title || c.store || c.website, typeOf(c.cardType).label].filter(Boolean).join(" · ");

export default function Search() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { accounts, txns, bal } = useBalances();
  const cards = useCards();
  const notes = useNotes();
  const holdings = useHoldings();
  const ipos = useIpos();
  const [q, setQ] = useState("");
  const dq = useDeferredValue(q); // typing stays instant on big diaries
  const input = useRef<any>(null);
  const diary = useDiaries();
  const r = useMemo(() => searchAll({ accounts, txns, cards, notes: notes as any, holdings: holdings as any, ipos, diary: diary as any, cardLabel }, dq), [accounts, txns, cards, notes, holdings, ipos, diary, dq]);

  const sections = [
    { key: "pages", title: "Pages", data: r.pages as any[] },
    { key: "entries", title: r.entries.length >= 60 ? "Entries (latest 60)" : "Entries", data: r.entries as any[] },
    { key: "cards", title: "Wallet", data: r.cards },
    { key: "notes", title: "Notes", data: r.notes as any[] },
    { key: "holdings", title: "Investments", data: r.holdings as any[] },
    { key: "ipos", title: "IPOs", data: r.ipos as any[] },
    { key: "diary", title: "Diary", data: r.diary as any[] },
  ].filter((s) => s.data.length);

  const row = (key: string, item: any, last: boolean): ReactNode => {
    if (key === "entries") return <EntryRow t={item as Txn} accounts={accounts} last={last} showDate swipe={false} />;
    if (key === "pages") {
      const a = item as Account;
      const v = bal[a.id] || 0;
      const party = isParty(a);
      return (
        <Line testID={`found-${a.name}`} icon={KIND_ICON[a.kind]} tint={a.color || kindOf(a.kind).tint} title={a.name}
          sub={party ? (v > 0 ? "Owes you" : v < 0 ? "You owe" : "Settled") : kindOf(a.kind).label} last={last}
          right={<Amount currency={a.currency} value={party ? Math.abs(v) : v} v="headline" c={party ? (v > 0 ? "green" : v < 0 ? "red" : "label2") : v < 0 ? "red" : "label"} />}
          onPress={() => router.push({ pathname: "/page/[id]", params: { id: a.id } })} />
      );
    }
    if (key === "cards") {
      const secret = isSecretType(item.cardType);
      return <Line icon={secret ? "lock" : "card"} tint={t.accent} title={cardLabel(item)} sub={item.last4 ? `•••• ${item.last4}` : item.username || item.holder || ""} last={last}
        onPress={() => router.push({ pathname: "/card/[id]", params: { id: item.id } })} />;
    }
    if (key === "notes") {
      const first = (item.blocks || []).map((b: any) => b.text).find((x: string) => x?.trim()) || "";
      return <Line icon="edit" tint={t.orange} title={item.title || "Untitled"} sub={first} last={last} onPress={() => router.push({ pathname: "/note/[id]", params: { id: item.id } })} />;
    }
    if (key === "diary") return <Line icon="diary" tint={t.accent} title={item.date} sub={String(item.text || "").split("\n")[0]} last={last} onPress={() => router.push({ pathname: "/diary/[date]", params: { date: item.date } })} />;
    if (key === "ipos") return <Line icon="invest" tint={t.accent} title={item.name} sub={resultLine(item)} last={last} onPress={() => router.push({ pathname: "/ipo/[id]", params: { id: item.id } })} />;
    return <Line icon="chart" tint={t.green} title={item.name} sub={item.where || ""} last={last} onPress={() => router.push({ pathname: "/holding", params: { id: item.id } })} />;
  };

  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 8 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: t.fill }}>
          <Icon name="search" size={18} color={t.label3} />
          <TextInput ref={input} testID="search-input" autoFocus value={q} onChangeText={setQ} placeholder="Search pages, entries, cards, notes" placeholderTextColor={t.label3}
            returnKeyType="search" autoCorrect={false} style={{ flex: 1, color: t.label, fontFamily: font.regular, fontSize: 16, padding: 0 }} />
          {q ? <Press accessibilityLabel="Clear" hitSlop={10} onPress={() => { setQ(""); input.current?.focus(); }}><Icon name="close" size={16} color={t.label3} /></Press> : null}
        </View>
      </View>
      <SectionList
        sections={sections as any}
        keyExtractor={(item: any, i) => `${item.id}-${i}`}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        stickySectionHeadersEnabled={false}
        initialNumToRender={20}
        contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: insets.bottom + 40 }}
        renderSectionHeader={({ section }) => <T v="label" c="label2" style={{ marginTop: space.l, marginBottom: 6, marginHorizontal: 4, textTransform: "uppercase", letterSpacing: 0.5 }}>{section.title}</T>}
        renderItem={({ item, index, section }) => (
          <View style={{ backgroundColor: t.surface, overflow: "hidden", borderTopLeftRadius: index === 0 ? radius.l : 0, borderTopRightRadius: index === 0 ? radius.l : 0,
            borderBottomLeftRadius: index === section.data.length - 1 ? radius.l : 0, borderBottomRightRadius: index === section.data.length - 1 ? radius.l : 0 }}>
            {row((section as any).key, item, index === section.data.length - 1)}
          </View>
        )}
        ListEmptyComponent={<T v="callout" c="label3" center style={{ marginTop: 48 }}>{dq.trim() ? `Nothing found for "${dq.trim()}"` : "Type a name, place, note or amount"}</T>}
      />
    </Page>
  );
}

function Line({ icon, tint, title, sub, right, last, onPress, testID }: { icon: any; tint: string; title: string; sub?: string; right?: ReactNode; last: boolean; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={onPress} scaleTo={0.99} style={{ flexDirection: "row", alignItems: "center", paddingLeft: space.l, gap: space.m }}>
      <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: tint + "22", alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={20} color={tint} />
      </View>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12, paddingRight: space.l, borderBottomWidth: last ? 0 : 0.5, borderColor: t.sep }}>
        <View style={{ flex: 1 }}>
          <T v="callout" lines={1}>{title}</T>
          {sub ? <T v="footnote" c="label2" lines={1}>{sub}</T> : null}
        </View>
        {right}
      </View>
    </Press>
  );
}
