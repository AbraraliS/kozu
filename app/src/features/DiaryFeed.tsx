// The diary inside the Notes tab: today first, then every written day, newest on top. Tap a day to open its page.
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { MOODS, diaryBlocks, hasWriting, onThisDay, sortMoments, type DiaryRec } from "../lib/diary";
import { saveDiary, useDiaries } from "../lib/hooks";
import { today } from "../lib/money";
import { loadPhoto } from "../lib/vault";
import { DatePicker } from "../ui/DatePicker";
import { Icon, type IconName } from "../ui/Icon";
import { Notice } from "../ui/glassy";
import { Button, Card, IconButton, Press, Section, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { font, radius, space, useTheme } from "../ui/theme";

export const openDay = (date: string) => router.push({ pathname: "/diary/[date]", params: { date } });
export const writeDay = (date: string, ask?: string) => { haptic.tap(); router.push({ pathname: "/diary/write", params: { date, ...(ask ? { ask } : {}) } }); };

/** Five faces with their names; tapping the chosen one again clears it. */
export function MoodRow({ day, rec }: { day: string; rec: DiaryRec | null }) {
  const t = useTheme();
  const pick = (m: number) => {
    haptic.tap();
    saveDiary({ ...(rec || { date: day }), date: day, mood: rec?.mood === m ? undefined : m } as DiaryRec).catch(() => toast("Could not save the mood.", { error: true }));
  };
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Mood" style={{ flexDirection: "row", gap: 4 }}>
      {MOODS.map((label, i) => {
        const on = rec?.mood === i + 1;
        return (
          <Press key={label} testID={`mood-${i + 1}`} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={() => pick(i + 1)} scaleTo={0.92}
            style={{ flex: 1, minHeight: 60, borderRadius: 18, alignItems: "center", justifyContent: "center", gap: 3, backgroundColor: on ? t.accentSoft : "transparent" }}>
            <Icon name={`mood${i + 1}` as IconName} size={28} color={on ? t.accent : t.label2} weight={on ? "fill" : "regular"} />
            <T v="caption" c={on ? "accent" : "label2"}>{label}</T>
          </Press>
        );
      })}
    </View>
  );
}

const wordsOf = (d: DiaryRec) => [...diaryBlocks(d).filter((b) => b.k !== "p" && b.k !== "hr" && b.text.trim()).map((b) => b.text), ...sortMoments(d.moments).map((m) => m.text)].join(" · ");
const photoOf = (d: DiaryRec) => diaryBlocks(d).find((b) => b.k === "p")?.text;

export function DiaryFeed() {
  const t = useTheme();
  const now = today();
  const diaries = useDiaries() as DiaryRec[];
  const [limit, setLimit] = useState(30);
  const [picking, setPicking] = useState(false);
  const marks = useMemo(() => new Map(diaries.filter(hasWriting).map((d) => [d.date, 1])), [diaries]);
  const rec = diaries.find((d) => d.date === now) || null;
  const said = rec ? wordsOf(rec) : "";
  const past = useMemo(() => diaries.filter((d) => d.date < now && hasWriting(d)).sort((a, b) => b.date.localeCompare(a.date)), [diaries, now]);
  const back = useMemo(() => onThisDay(now, diaries), [now, diaries]);
  const months = useMemo(() => {
    const m = new Map<string, DiaryRec[]>();
    for (const d of past.slice(0, limit)) m.set(d.date.slice(0, 7), [...(m.get(d.date.slice(0, 7)) || []), d]);
    return [...m];
  }, [past, limit]);
  return (
    <View testID="diary-feed" style={{ marginTop: space.l }}>
      <Card style={{ gap: space.m }}>
        <T v="headline">How was today?</T>
        <MoodRow day={now} rec={rec} />
        {said ? <Press testID="feed-today" accessibilityRole="button" onPress={() => openDay(now)} scaleTo={0.99}><T v="callout" lines={4} style={{ lineHeight: 24 }}>{said}</T></Press> : null}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button testID="feed-write" title={said ? "Write more" : "Write"} icon="edit" small style={{ flex: 1 }} onPress={() => writeDay(now)} />
          <Button testID="feed-pick" title="Pick a day" icon="calendar" kind="secondary" small style={{ flex: 1 }} onPress={() => { haptic.tap(); setPicking(true); }} />
          {past.length ? <IconButton testID="diary-month" icon="search" label="Search the diary" onPress={() => router.push("/diary")} /> : null}
        </View>
      </Card>
      <DatePicker visible={picking} onClose={() => setPicking(false)} mode="day" value={now} onPick={openDay} marks={marks} />
      {back.map((b) => <Notice key={b.date} tone="purple" icon="history" style={{ marginTop: space.m }} onPress={() => openDay(b.date)}>{`${b.label}: ${wordsOf(b.rec).slice(0, 90)}`}</Notice>)}
      {months.map(([key, list]) => (
        <Section key={key} title={new Date(`${key}-15T12:00:00`).toLocaleDateString("en-IN", { month: "long", ...(key.slice(0, 4) === now.slice(0, 4) ? {} : { year: "numeric" }) })}>
          <Card pad={false}>{list.map((d, i) => <DayRow key={d.date} d={d} last={i === list.length - 1} />)}</Card>
        </Section>
      ))}
      {past.length > limit ? <Button kind="secondary" title="Show more" onPress={() => setLimit(limit + 30)} style={{ marginTop: space.l }} /> : null}
    </View>
  );
}

function DayRow({ d, last }: { d: DiaryRec; last: boolean }) {
  const t = useTheme();
  const id = photoOf(d);
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => { let live = true; if (id) loadPhoto(id).then((u) => { if (live) setPhoto(u); }).catch(() => {}); else setPhoto(null); return () => { live = false; }; }, [id]);
  const at = new Date(`${d.date}T12:00:00`);
  return (
    <Press testID={`feed-${d.date}`} accessibilityRole="button" accessibilityLabel={`${at.toLocaleDateString("en-IN", { day: "numeric", month: "long" })}${d.mood ? `, ${MOODS[d.mood - 1]}` : ""}`} onPress={() => openDay(d.date)} scaleTo={0.99}
      style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: space.l, paddingVertical: 12, minHeight: 68, borderBottomWidth: last ? 0 : 0.5, borderColor: t.sep }}>
      <View style={{ width: 36, alignItems: "center" }}>
        <T v="title3" num style={{ fontFamily: font.semibold }}>{at.getDate()}</T>
        <T v="caption" c="label2">{at.toLocaleDateString("en-IN", { weekday: "short" })}</T>
      </View>
      <T v="footnote" lines={2} style={{ flex: 1, lineHeight: 20 }}>{wordsOf(d) || (d.mood ? MOODS[d.mood - 1] : "Photo")}</T>
      {photo ? <Image source={{ uri: photo }} style={{ width: 44, height: 44, borderRadius: radius.s }} contentFit="cover" /> : null}
      {d.mood ? <Icon name={`mood${d.mood}` as IconName} size={22} color={t.accent} /> : null}
    </Press>
  );
}
