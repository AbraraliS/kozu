// All diary days: a month calendar with a dot on every written day, search across every day, and filters by mood
// or by a person or place named that day. Tap a day to open its page.
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, TextInput, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MOODS, searchDiary, writtenDays } from "../../lib/diary";
import { useAccounts, useDiaries } from "../../lib/hooks";
import { today } from "../../lib/money";
import { DatePicker } from "../../ui/DatePicker";
import { Icon, type IconName } from "../../ui/Icon";
import { Chip, IconButton, Press, T, haptic } from "../../ui/kit";
import { Page } from "../../ui/Page";
import { font, radius, space, useTheme } from "../../ui/theme";

const WEEK = ["M", "T", "W", "T", "F", "S", "S"];
const monthName = (y: number, m: number) => new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

export default function DiaryMonth() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const diaries = useDiaries();
  const accounts = useAccounts();
  const now = today();
  const [ym, setYm] = useState<[number, number]>(() => [Number(now.slice(0, 4)), Number(now.slice(5, 7))]);
  const [y, m] = ym;
  const key = `${y}-${String(m).padStart(2, "0")}`;
  const dots = useMemo(() => writtenDays(diaries, key), [diaries, key]);
  const moodOf = useMemo(() => new Map(diaries.map((d) => [d.date, d.mood])), [diaries]);
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState("");
  const [mood, setMood] = useState<number | undefined>();
  const [tag, setTag] = useState<string | undefined>();
  const searching = !!(q.trim() || mood || tag);
  const found = useMemo(() => (searching ? searchDiary(diaries, q, { mood, tag }) : []), [searching, diaries, q, mood, tag]);
  // People and places named most often, as filter chips.
  const people = useMemo(() => {
    const n = new Map<string, number>();
    for (const d of diaries) for (const id of d.tags || []) n.set(id, (n.get(id) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id]) => accounts.find((a) => a.id === id)).filter(Boolean) as typeof accounts;
  }, [diaries, accounts]);

  const first = new Date(y, m - 1, 1);
  const lead = (first.getDay() + 6) % 7; // Monday first
  const days = new Date(y, m, 0).getDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const cw = Math.floor((Math.min(width, 760) - space.l * 2) / 7);
  const shift = (n: number) => {
    const d = new Date(y, m - 1 + n, 1);
    if (`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` > now.slice(0, 7)) return;
    haptic.tap();
    setYm([d.getFullYear(), d.getMonth() + 1]);
  };

  const header = (
    <View>
      <View style={{ flexDirection: "row", alignItems: "center", marginTop: space.s }}>
        <T v="title" style={{ flex: 1 }}>All days</T>
        <Press testID="diary-today" onPress={() => router.push({ pathname: "/diary/[date]", params: { date: now } })}
          style={{ height: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: t.accent, justifyContent: "center" }}>
          <T v="label" style={{ color: t.accentInk }}>Write today</T>
        </Press>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: space.m, height: 44, borderRadius: radius.m, backgroundColor: t.surface, paddingHorizontal: 12 }}>
        <Icon name="search" size={18} color={t.label3} />
        <TextInput testID="diary-search" value={q} onChangeText={setQ} placeholder="Search every day" placeholderTextColor={t.label3}
          style={{ flex: 1, color: t.label, fontFamily: font.regular, fontSize: 16 }} />
        {q ? <IconButton icon="close" label="Clear" size={30} onPress={() => setQ("")} /> : null}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: space.s }}>
        {MOODS.map((label, i) => <Chip key={label} label={label} icon={`mood${i + 1}` as IconName} active={mood === i + 1} onPress={() => setMood(mood === i + 1 ? undefined : i + 1)} />)}
        {people.map((a) => <Chip key={a.id} label={a.name} icon="person" active={tag === a.id} onPress={() => setTag(tag === a.id ? undefined : a.id)} />)}
      </View>
      {!searching ? (
        <View style={{ marginTop: space.l }}>
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Press onPress={() => { haptic.tap(); setPicking(true); }} scaleTo={0.97} accessibilityRole="button" accessibilityLabel={`${monthName(y, m)}. Choose a month or year`} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 }}>
              <T v="headline">{monthName(y, m)}</T>
              <Icon name="down" size={16} color={t.label2} />
            </Press>
            <DatePicker visible={picking} onClose={() => setPicking(false)} mode="month" value={key} onPick={(v) => setYm([Number(v.slice(0, 4)), Number(v.slice(5, 7))])} />
            <IconButton icon="left" label="Month before" size={44} onPress={() => shift(-1)} />
            <IconButton icon="right" label="Month after" size={44} onPress={() => shift(1)} />
          </View>
          <View style={{ flexDirection: "row", marginTop: space.s }}>
            {WEEK.map((w, i) => <T key={i} v="caption" c="label3" center style={{ width: cw }}>{w}</T>)}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {cells.map((d, i) => {
              if (!d) return <View key={`e${i}`} style={{ width: cw, height: cw }} />;
              const date = `${key}-${String(d).padStart(2, "0")}`;
              const future = date > now;
              const has = dots.has(date);
              const md = moodOf.get(date);
              return (
                <Press key={date} testID={`day-${date}`} disabled={future} accessibilityLabel={`${d} ${monthName(y, m)}${has ? ", written" : ""}`}
                  onPress={() => router.push({ pathname: "/diary/[date]", params: { date } })} scaleTo={0.92}
                  style={{ width: cw, height: cw, alignItems: "center", justifyContent: "center" }}>
                  <View style={{ width: cw - 8, height: cw - 8, borderRadius: (cw - 8) / 2, alignItems: "center", justifyContent: "center", backgroundColor: date === now ? t.accentSoft : "transparent" }}>
                    <T v="callout" c={future ? "label3" : "label"} style={{ fontFamily: has ? font.semibold : font.regular }}>{d}</T>
                    {has ? <View style={{ position: "absolute", bottom: 5, width: 5, height: 5, borderRadius: 3, backgroundColor: md && md <= 2 ? t.orange : t.accent }} /> : null}
                  </View>
                </Press>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );

  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", paddingTop: insets.top + 6, paddingHorizontal: space.m }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
      </View>
      <FlatList
        data={found}
        keyExtractor={(d) => d.date}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: insets.bottom + 40, maxWidth: 760, width: "100%", alignSelf: "center" }}
        ListEmptyComponent={searching ? <T v="callout" c="label2" style={{ marginTop: space.l }}>No days match.</T> : undefined}
        renderItem={({ item }) => (
          <Press onPress={() => router.push({ pathname: "/diary/[date]", params: { date: item.date } })} style={{ marginTop: space.s, padding: 14, borderRadius: radius.l, backgroundColor: t.surface }}>
            <T v="caption" c="label2">{new Date(`${item.date}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}{item.mood ? ` · ${MOODS[item.mood - 1]}` : ""}</T>
            <T v="callout" lines={3}>{item.text || ""}</T>
          </Press>
        )}
      />
    </Page>
  );
}
