// Search everything: pages with their balances first (the thing people look for most), then entries,
// cards and passwords (names only), notes and investments, and the app's own screens. Tap a result to open it.
import { router } from "expo-router";
import { useDeferredValue, useMemo, useRef, useState, type ReactNode } from "react";
import { ScrollView, SectionList, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { typeOf, isSecretType } from "../lib/cards";
import { saveSettings, useSettings, useBalances, useCards, useDiaries, useHoldings, useIpos, useNotes } from "../lib/hooks";
import { today, isParty, kindOf, type Account, type Txn } from "../lib/money";
import { resultLine } from "../features/ipo";
import { inIndia } from "../lib/currency";
import { bankOf, type Bill } from "../lib/bills";
import { allSpends } from "../lib/cardspends";
import { useVault } from "../lib/vault";
import { Paise } from "../features/bills";
import { dayText } from "../lib/khata";
import { almost, readQuery, searchAll, snippet } from "../lib/search";
import { catIcon, Icon, KIND_ICON, type IconName } from "../ui/Icon";
import { Amount, Chip, IconButton, Press, T } from "../ui/kit";
import { EntryRow } from "../ui/money";
import { Page } from "../ui/Page";
import { SearchField } from "../ui/SearchField";
import { font, radius, space, useTheme } from "../ui/theme";

const cardLabel = (c: Record<string, any>) => [c.owner ? `${c.owner}'s` : "", c.bank || c.title || c.store || c.website, typeOf(c.cardType).label].filter(Boolean).join(" · ");

/** Screens and settings, found by what people call them. */
const PLACES: { id: string; title: string; also: string; icon: IconName; to: any }[] = [
  { id: "ask", title: "Kozu AI", also: "chat question assistant key", icon: "ask", to: "/ask" },
  { id: "passwords", title: "Passwords", also: "login 2fa otp codes", icon: "lock", to: "/passwords" },
  { id: "diary", title: "Diary", also: "day journal mood calendar", icon: "diary", to: "/diary" },
  { id: "invest", title: "Investments", also: "stocks funds gold deposits shares", icon: "chart", to: "/invest" },
  { id: "ipo", title: "IPOs", also: "allotment listing apply", icon: "invest", to: "/ipo" },
  { id: "bills", title: "Card bills", also: "credit card due statement pay upi", icon: "receipt", to: "/bills" },
  { id: "spends", title: "Every card spend", also: "credit card statement shops subscriptions", icon: "search", to: "/spends" },
  { id: "mail", title: "Bank mail", also: "gmail email inbox statement", icon: "sms", to: "/mail" },
  { id: "goals", title: "Goals", also: "save target", icon: "bank", to: "/goals" },
  { id: "reports", title: "Reports", also: "statement pdf tax year export", icon: "chart", to: "/reports" },
  { id: "photos", title: "Photos", also: "pictures bills gallery", icon: "photo", to: "/photos" },
  { id: "count", title: "Count cash", also: "notes coins", icon: "count", to: "/count" },
  { id: "currency", title: "Currency", also: "money symbol rupee dollar", icon: "cash", to: "/currency" },
  { id: "import", title: "Import a statement", also: "bank csv excel pdf", icon: "download", to: "/import-statement" },
  { id: "bin", title: "Recycle bin", also: "deleted restore undo", icon: "trash", to: "/bin" },
  { id: "security", title: "Security", also: "lock fingerprint password recovery screenshot", icon: "shield", to: "/settings?section=security" },
  { id: "sync", title: "Sync", also: "web browser laptop computer devices", icon: "sync", to: "/settings?section=sync" },
  { id: "data", title: "Backups & data", also: "backup restore export", icon: "download", to: "/settings?section=data" },
  { id: "look", title: "Look & feel", also: "dark light theme glass classic vibration widget smooth hz", icon: "moon", to: "/settings?section=look" },
  { id: "auto", title: "Auto-fill & reminders", also: "sms notification bank messages", icon: "sms", to: "/settings?section=autofill" },
];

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
  const bills = useVault((s) => s.data.bill), rules = useSettings().rules;
  const spends = useMemo(() => (inIndia() ? allSpends(Object.values(bills) as unknown as Bill[], rules) : []), [bills, rules]);
  const r = useMemo(() => searchAll({ spends, accounts, txns, cards, notes: notes as any, holdings: holdings as any, ipos, diary: diary as any, cardLabel }, dq), [accounts, txns, cards, notes, holdings, ipos, diary, spends, dq]);

  const asked = useMemo(() => readQuery(dq, today()), [dq]);
  const saved = useSettings().searches || [];
  const [only, setOnly] = useState("all");
  /** Remembered when a result is opened: half-typed words are not worth keeping. */
  const keep = () => {
    const s = q.trim();
    if (s.length > 1 && saved[0] !== s) saveSettings({ searches: [s, ...saved.filter((x) => x.toLowerCase() !== s.toLowerCase())].slice(0, 8) }).catch(() => {});
  };
  const go = (to: any) => { keep(); router.push(to); };
  const places = asked.words.length && !asked.from && asked.min == null && asked.max == null ? PLACES.filter((p) => (!["ipo", "bills", "spends", "mail"].includes(p.id) || inIndia()) && almost(`${p.title} ${p.also}`, asked.words)).slice(0, 4) : [];
  const all = [
    { key: "pages", title: "Pages", data: r.pages as any[] },
    { key: "entries", title: "Entries", data: r.entries as any[] },
    { key: "spends", title: "On your cards", data: r.spends as any[] },
    { key: "cards", title: "Wallet", data: r.cards },
    { key: "notes", title: "Notes", data: r.notes as any[] },
    { key: "holdings", title: "Investments", data: r.holdings as any[] },
    { key: "ipos", title: "IPOs", data: r.ipos as any[] },
    { key: "diary", title: "Diary", data: r.diary as any[] },
    { key: "places", title: "In Kozu", data: places as any[] },
  ].filter((s) => s.data.length);
  const sections = only === "all" || !all.some((s) => s.key === only) ? all : all.filter((s) => s.key === only);
  const typed = !!dq.trim();

  const row = (key: string, item: any, last: boolean): ReactNode => {
    if (key === "places") return <Line testID={`go-${item.id}`} icon={item.icon} tint={t.accent} title={item.title} words={asked.words} last={last} onPress={() => go(item.to)} />;
    if (key === "entries") return <EntryRow t={item as Txn} accounts={accounts} last={last} showDate swipe={false} onPress={() => go({ pathname: "/entry", params: { id: item.id } })} />;
    if (key === "pages") {
      const a = item as Account;
      const v = bal[a.id] || 0;
      const party = isParty(a);
      return (
        <Line testID={`found-${a.name}`} icon={KIND_ICON[a.kind]} tint={a.color || kindOf(a.kind).tint} title={a.name}
          sub={party ? (v > 0 ? "Owes you" : v < 0 ? "You owe" : "Settled") : kindOf(a.kind).label} words={asked.words} last={last}
          right={<Amount currency={a.currency} value={party ? Math.abs(v) : v} v="headline" c={party ? (v > 0 ? "green" : v < 0 ? "red" : "label2") : v < 0 ? "red" : "label"} />}
          onPress={() => go({ pathname: "/page/[id]", params: { id: a.id } })} />
      );
    }
    if (key === "cards") {
      const secret = isSecretType(item.cardType);
      return <Line icon={secret ? "lock" : "card"} tint={t.accent} title={cardLabel(item)} sub={item.last4 ? `•••• ${item.last4}` : item.username || item.holder || ""} words={asked.words} last={last}
        onPress={() => go({ pathname: "/card/[id]", params: { id: item.id } })} />;
    }
    if (key === "notes") {
      const first = item.locked ? "Locked" : snippet((item.blocks || []).map((b: any) => (b.k === "p" ? b.ocr : b.text)).filter(Boolean).join(" "), asked.words);
      return <Line icon="edit" tint={t.orange} title={item.title || "Untitled"} sub={first} words={asked.words} last={last} onPress={() => go({ pathname: "/note/[id]", params: { id: item.id } })} />;
    }
    if (key === "spends") return <Line icon={item.a < 0 ? "refund" : catIcon("expense", item.cat)} tint={item.a < 0 ? t.green : t.accent} title={item.name} sub={`${dayText(item.day)} · ${bankOf(item.bank).name} ··${item.last4}`} words={asked.words} last={last} right={<Paise p={Math.abs(item.a)} sign={item.a < 0} c={item.a < 0 ? "green" : "label"} />}
      onPress={() => go({ pathname: "/bill/[key]", params: { key: `${item.bank}-${item.last4}` } })} />;
    if (key === "diary") return <Line icon="diary" tint={t.accent} title={new Date(`${item.date}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })} sub={snippet(String(item.text || ""), asked.words)} words={asked.words} last={last} onPress={() => go({ pathname: "/diary/[date]", params: { date: item.date } })} />;
    if (key === "ipos") return <Line icon="invest" tint={t.accent} title={item.name} sub={resultLine(item)} words={asked.words} last={last} onPress={() => go({ pathname: "/ipo/[id]", params: { id: item.id } })} />;
    return <Line icon="chart" tint={t.green} title={item.name} sub={item.where || ""} words={asked.words} last={last} onPress={() => go({ pathname: "/holding", params: { id: item.id } })} />;
  };

  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 8 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <SearchField ref={input} testID="search-input" autoFocus placeholder="Search everything" value={q} onChange={setQ} style={{ flex: 1 }} />
      </View>
      {typed && all.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: space.l, paddingVertical: 4 }}>
          <Chip label="All" active={sections === all} onPress={() => setOnly("all")} />
          {all.map((s) => <Chip key={s.key} testID={`only-${s.key}`} label={`${s.title} ${s.key === "entries" && s.data.length >= 60 ? "60+" : s.data.length}`} active={sections !== all && only === s.key} onPress={() => setOnly(only === s.key ? "all" : s.key)} />)}
        </ScrollView>
      ) : null}
      <SectionList
        sections={sections as any}
        keyExtractor={(item: any, i) => `${item.id}-${i}`}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        stickySectionHeadersEnabled={false}
        initialNumToRender={20}
        contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: insets.bottom + 40 }}
        ListHeaderComponent={typed && r.loose ? <T v="footnote" c="label2" style={{ marginTop: space.m, marginHorizontal: 4 }}>Closest matches</T> : undefined}
        renderSectionHeader={({ section }) => (
          <View style={{ flexDirection: "row", alignItems: "center", marginTop: space.l, marginBottom: 6, marginHorizontal: 4 }}>
            <T v="label" c="label2" style={{ flex: 1 }}>{section.title}</T>
            {(section as any).key === "entries" && r.spent ? <View style={{ flexDirection: "row", gap: 4 }}><T v="label" c="label2">Spent</T><Amount value={r.spent} v="label" /></View> : null}
          </View>
        )}
        renderItem={({ item, index, section }) => (
          <View style={{ backgroundColor: t.surface, overflow: "hidden", borderTopLeftRadius: index === 0 ? radius.l : 0, borderTopRightRadius: index === 0 ? radius.l : 0,
            borderBottomLeftRadius: index === section.data.length - 1 ? radius.l : 0, borderBottomRightRadius: index === section.data.length - 1 ? radius.l : 0 }}>
            {row((section as any).key, item, index === section.data.length - 1)}
          </View>
        )}
        ListEmptyComponent={typed ? (
          <View style={{ alignItems: "center", gap: space.l, marginTop: 48 }}>
            <T v="callout" c="label2" center>{`Nothing found for "${dq.trim()}"`}</T>
            <Chip testID="search-ask" icon="ask" label="Ask Kozu AI" onPress={() => go({ pathname: "/ask", params: { q: dq.trim() } })} />
          </View>
        ) : (
          <View style={{ gap: space.l, marginTop: space.m }}>
            {saved.length ? (
              <View>
                <View style={{ flexDirection: "row", alignItems: "center", marginHorizontal: 4 }}>
                  <T v="label" c="label2" style={{ flex: 1 }}>Recent</T>
                  <Press testID="recent-clear" accessibilityRole="button" onPress={() => { saveSettings({ searches: [] }).catch(() => {}); }} style={{ minHeight: 44, justifyContent: "center", paddingLeft: 16 }}><T v="label" c="accent">Clear</T></Press>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{saved.map((x) => <Chip key={x} icon="history" label={x} onPress={() => setQ(x)} />)}</View>
              </View>
            ) : null}
            <View>
              <T v="label" c="label2" style={{ marginHorizontal: 4, marginBottom: 10 }}>Try</T>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{["yesterday", "last month", "food this month", "over 1000", "backup"].map((x) => <Chip key={x} testID={`try-${x}`} label={x} onPress={() => setQ(x)} />)}</View>
            </View>
          </View>
        )}
      />
    </Page>
  );
}

/** The text with the searched words in the accent colour. */
function Marked({ text, words }: { text: string; words?: string[] }) {
  const t = useTheme();
  const w = (words || []).filter(Boolean).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!w.length) return <>{text}</>;
  return <>{text.split(new RegExp(`(${w.join("|")})`, "gi")).map((p, i) => (i % 2 ? <Text key={i} style={{ color: t.accent, fontFamily: font.semibold }}>{p}</Text> : p))}</>;
}

function Line({ icon, tint, title, sub, right, last, onPress, testID, words }: { words?: string[]; icon: any; tint: string; title: string; sub?: string; right?: ReactNode; last: boolean; onPress: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={onPress} scaleTo={0.99} style={{ flexDirection: "row", alignItems: "center", paddingLeft: space.l, gap: space.m }}>
      <View style={{ width: 38, height: 38, borderRadius: 13, backgroundColor: tint + "22", alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={20} color={tint} />
      </View>
      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12, paddingRight: space.l, borderBottomWidth: last ? 0 : 0.5, borderColor: t.sep }}>
        <View style={{ flex: 1 }}>
          <T v="callout" lines={1}><Marked text={title} words={words} /></T>
          {sub ? <T v="footnote" c="label2" lines={1}><Marked text={sub} words={words} /></T> : null}
        </View>
        {right}
      </View>
    </Press>
  );
}
