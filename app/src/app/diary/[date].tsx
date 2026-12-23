// A diary page for one day (docs/plans/diary.md): your words, timed moments, an optional mood, the day in Kozu
// (worked out from your records, never copied), and the same day last month and last year. Swipe sideways for the
// day before or after. Saves as you write and before Kozu locks.
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Share, TextInput, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeIn } from "react-native-reanimated";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { chat } from "../../lib/ai";
import { dayInKozu, diaryBlocks, diaryMarkdown, editMoment, onThisDay, sortMoments, withBlocks, type DiaryRec, dayTimeline, hasWriting } from "../../lib/diary";
import { MoodRow, writeDay } from "../../features/DiaryFeed";
import { friendlyError } from "../../lib/errors";
import { aiConfig, saveDiary, saveMoment, useAccounts, useDiaries, useSettings } from "../../lib/hooks";
import { addDays, today } from "../../lib/money";
import { blocksToMarkdown, fromMarkdown, isBlank } from "../../lib/notes";
import { BlocksView } from "../../features/notes/BlocksView";
import { away, useVault } from "../../lib/vault";
import { DatePicker } from "../../ui/DatePicker";
import { Icon, type IconName } from "../../ui/Icon";
import { Amount, Card, IconButton, Press, Section, T, haptic, Button, Chip } from "../../ui/kit";
import { openMenu } from "../../ui/menu";
import { toast } from "../../ui/toast";
import { Page } from "../../ui/Page";
import { font, radius, space, useTheme } from "../../ui/theme";

/** Easy ways to begin; the one tapped becomes a heading on the page. */
const ASKS = ["Best part of the day", "Who I met", "What I learned", "Thankful for"];
/** "Wed, 23 December": the year stands above it for other days. */
const titleDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "long" });
const longDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export default function DiaryDay() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string }>();
  const day = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) && params.date !== "today" ? params.date : today();
  const diaries = useDiaries();
  const rec = useMemo(() => diaries.find((d) => d.date === day) || null, [diaries, day]);
  const data = useVault((s) => s.data);
  const accounts = useAccounts();
  const settings = useSettings();
  const kozu = useMemo(() => dayInKozu(day, data), [day, data.txn, data.note, data.count, data.card]);
  const back = useMemo(() => onThisDay(day, diaries), [day, diaries]);
  const name = (id?: string) => accounts.find((a) => a.id === id)?.name || "";

  // Your words are written on a full page (diary/write); here they are read.
  const blocks = useMemo(() => diaryBlocks(rec), [rec]);
  const text = useMemo(() => blocksToMarkdown(blocks), [blocks]);
  const write = () => writeDay(day);
  const written = useMemo(() => new Set((diaries as DiaryRec[]).filter(hasWriting).map((d) => d.date)), [diaries]);
  const line = useMemo(() => dayTimeline(rec?.moments, kozu), [rec, kozu]);
  const marks = useMemo(() => new Map([...written].map((d) => [d, 1])), [written]);
  const [picking, setPicking] = useState(false);
  const [all, setAll] = useState(false);
  // A busy day is folded, but never your own lines.
  const shown = all ? line : line.filter((x, i) => i < 12 || x.kind === "moment");
  useEffect(() => setAll(false), [day]);

  const [moment, setMoment] = useState("");
  const addLine = async () => {
    const s = moment.trim();
    if (!s) return;
    setMoment("");
    haptic.light();
    await saveMoment(day, s, "written").catch((e) => toast(friendlyError(e), { error: true }));
  };

  // Kozu AI "Write my day": a draft from the day's moments and money. Nothing is kept until you tap Keep.
  const cfg = aiConfig(settings);
  const [draft, setDraft] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const writeMyDay = async () => {
    if (!cfg) return;
    setWriting(true);
    setDraft("");
    const facts = [
      ...sortMoments(rec?.moments).map((m) => `${m.at} ${m.text}`),
      ...kozu.entries.map((e) => `${e.time || ""} ${e.kind} ${e.amount} ${e.category || ""} ${e.note || ""} ${e.from ? "from " + name(e.from) : ""} ${e.to ? "to " + name(e.to) : ""}`.replace(/\s+/g, " ")),
      ...kozu.notes.map((n) => `note: ${n.title}`),
      text.trim() ? `already written: ${text.trim().slice(0, 600)}` : "",
    ].filter(Boolean);
    try {
      const out = await chat(cfg, [
        { role: "system", content: "You help someone keep a personal diary. From the facts of their day, write 3 to 5 short first-person lines in plain words, warm and honest, no headings, no lists, no made-up events. Same language as the facts." },
        { role: "user", content: facts.join("\n") || "Nothing recorded yet." },
      ], { onToken: (p) => setDraft((d) => (d || "") + p) });
      setDraft(out.trim());
    } catch (e) {
      setDraft(null);
      toast(friendlyError(e, "Kozu AI is not reachable now."), { error: true });
    } finally {
      setWriting(false);
    }
  };

  const keepDraft = () => {
    const next = withBlocks({ ...(rec || { date: day }), date: day } as DiaryRec, [...blocks.filter((x) => x.text.trim() || x.k === "hr"), ...fromMarkdown(draft!.trim())]);
    saveDiary(next).then(() => { setDraft(null); haptic.success(); }).catch((e) => toast(friendlyError(e, "Could not save the diary. Try again."), { error: true }));
  };

  const go = (n: number) => {
    const next = addDays(day, n);
    if (next > today()) return;
    haptic.tap();
    router.setParams({ date: next });
  };
  const swipe = Gesture.Pan().activeOffsetX([-40, 40]).failOffsetY([-14, 14]).onEnd((e) => {
    if (e.translationX > 90) scheduleOnRN(go, -1);
    else if (e.translationX < -90) scheduleOnRN(go, 1);
  });

  const share = async () => {
    const md = diaryMarkdown([{ ...(rec || { date: day }), blocks } as DiaryRec]);
    if (!md.trim()) return toast("Nothing written for this day yet.");
    await away(() => Share.share({ message: md })).catch(() => {});
  };

  const momentMenu = (id: string, cur: string) => openMenu({
    title: cur,
    items: [
      { label: "Edit", icon: "edit", onPress: () => setEditing({ id, text: cur }) },
      { label: "Remove", icon: "trash", danger: true, onPress: () => rec && saveDiary(editMoment(rec, id, "")).catch(() => {}) },
    ],
  });
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const saveEdit = () => {
    if (rec && editing) saveDiary(editMoment(rec, editing.id, editing.text)).catch(() => {});
    setEditing(null);
  };

  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 6, paddingHorizontal: space.m, paddingBottom: 4 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <View style={{ flex: 1 }} />
        <IconButton testID="diary-month" icon="search" label="Search the diary" onPress={() => router.push("/diary")} />
        <IconButton icon="share" label="Share this day" onPress={share} />
      </View>
      <GestureDetector gesture={swipe}>
        <View collapsable={false} style={{ flex: 1 }}>
        <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: insets.bottom + 60, maxWidth: 760, width: "100%", alignSelf: "center" }}>
          <Press onPress={() => { haptic.tap(); setPicking(true); }} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={`${longDay(day)}. Choose a date`} style={{ marginTop: space.s, alignSelf: "flex-start" }}>
            <T v="footnote" c="label2">{day === today() ? "Today" : day === addDays(today(), -1) ? "Yesterday" : day.slice(0, 4)}</T>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <T v="title" testID="diary-date">{titleDay(day)}</T>
              <Icon name="down" size={18} color={t.label2} />
            </View>
          </Press>
          <DatePicker visible={picking} onClose={() => setPicking(false)} mode="day" value={day} onPick={(d) => router.setParams({ date: d })} marks={marks} />

          <Days day={day} written={written} />
          <Card style={{ marginTop: space.l, padding: 8 }}><MoodRow day={day} rec={rec} /></Card>

          {/* Your words */}
          <Card style={{ marginTop: space.m, gap: space.m }}>
            <Press testID="diary-words" accessibilityRole="button" accessibilityLabel="Write" onPress={write} scaleTo={0.995} style={{ minHeight: 44, justifyContent: "center" }}>
              {isBlank(blocks) ? <T v="body" c="label2">{day === today() ? "How was your day?" : "What happened this day?"}</T> : <BlocksView blocks={blocks} />}
            </Press>
            {isBlank(blocks) ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {ASKS.map((q) => <Chip key={q} label={q} onPress={() => writeDay(day, q)} />)}
              </View>
            ) : null}
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button small icon="edit" title="Write" style={{ flex: 1 }} onPress={write} />
              {cfg ? <Button testID="diary-ai" small kind="secondary" icon="sparkle" title={writing ? "Writing..." : "Write it for me"} disabled={writing} style={{ flex: 1.3 }} onPress={writeMyDay} /> : null}
            </View>
          </Card>
          {draft !== null ? (
            <Animated.View entering={FadeIn} style={{ marginTop: space.s, padding: 14, borderRadius: radius.l, borderWidth: 1, borderColor: t.accent + "55", gap: 10 }}>
              <T v="caption" c="label2">Kozu AI's draft. Nothing is kept until you tap Keep.</T>
              <T v="callout" style={{ lineHeight: 24 }}>{draft || "..."}</T>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Press testID="diary-ai-keep" disabled={writing || !draft} onPress={keepDraft}
                  style={{ height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: t.accent, justifyContent: "center" }}>
                  <T v="label" style={{ color: t.accentInk }}>Keep</T>
                </Press>
                <Press onPress={() => setDraft(null)} style={{ height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: t.fill, justifyContent: "center" }}>
                  <T v="label">Discard</T>
                </Press>
              </View>
            </Animated.View>
          ) : null}

          {/* The whole day by the clock: quick lines and what Kozu already holds */}
          <Section title="The day">
            <Card pad={false}>
              {kozu.entries.length ? (
                <View style={{ flexDirection: "row", gap: space.l, padding: space.l, borderBottomWidth: 0.5, borderColor: t.sep }}>
                  <View style={{ flex: 1 }}><T v="caption" c="label2">Spent</T><Amount value={kozu.spent} v="headline" /></View>
                  <View style={{ flex: 1 }}><T v="caption" c="label2">Got</T><Amount value={kozu.earned} v="headline" c="green" /></View>
                  {kozu.moved ? <View style={{ flex: 1 }}><T v="caption" c="label2">Moved</T><Amount value={kozu.moved} v="headline" c="label2" /></View> : null}
                </View>
              ) : null}
              {shown.map((x) => x.kind === "moment" ? (
                editing?.id === x.moment.id ? (
                  <TextInput key={x.moment.id} autoFocus value={editing!.text} onChangeText={(s: string) => setEditing({ id: x.moment.id, text: s })} onSubmitEditing={saveEdit} onBlur={saveEdit}
                    style={{ minHeight: 48, paddingHorizontal: 16, color: t.label, fontFamily: font.regular, fontSize: 16 }} />
                ) : (
                  <Line key={x.moment.id} testID={`moment-${x.at}`} at={x.at} icon={x.moment.source === "voice" ? "mic" : x.moment.source === "scan" ? "scan" : x.moment.source === "sms" ? "sms" : "edit"} text={x.moment.text} wrap onPress={() => momentMenu(x.moment.id, x.moment.text)} />
                )
              ) : x.kind === "txn" ? (
                <Line key={x.txn.id} at={x.at} icon={x.txn.kind === "income" ? "in" : x.txn.kind === "transfer" ? "move" : "out"} tint={x.txn.kind === "income" ? t.green : undefined}
                  text={x.txn.note || x.txn.category || (x.txn.kind === "transfer" ? `${name(x.txn.from)} → ${name(x.txn.to)}` : "Entry")} right={<Amount value={x.txn.amount} v="callout" />} onPress={() => router.push({ pathname: "/entry", params: { id: x.txn.id } })} />
              ) : (
                <Line key={x.kind + x.id} icon={x.kind === "note" ? "notes" : x.kind === "card" ? "card" : "count"} text={x.text} right={x.total != null ? <Amount value={x.total} v="callout" /> : undefined}
                  onPress={x.kind === "note" ? () => router.push({ pathname: "/note/[id]", params: { id: x.id } }) : x.kind === "card" ? () => router.push({ pathname: "/card/[id]", params: { id: x.id } }) : undefined} />
              ))}
              {shown.length < line.length ? <Press onPress={() => setAll(true)} accessibilityRole="button" style={{ minHeight: 48, justifyContent: "center", paddingHorizontal: 16 }}><T v="callout" c="accent">Show all {line.length}</T></Press> : null}
              <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 6, minHeight: 52 }}>
                <TextInput testID="moment-add" value={moment} onChangeText={setMoment} onSubmitEditing={addLine} returnKeyType="done" blurOnSubmit={false}
                  placeholder={day === today() ? "Add a line, like: met Sam" : "Add a line"} placeholderTextColor={t.label2}
                  style={{ flex: 1, minHeight: 48, color: t.label, fontFamily: font.regular, fontSize: 16 }} />
                {moment.trim() ? <IconButton icon="add" label="Add line" size={44} onPress={addLine} /> : null}
              </View>
            </Card>
          </Section>

          {/* On this day */}
          {back.length ? (
            <Section title="On this day">
              {back.map((b) => (
                <Press key={b.date} onPress={() => router.setParams({ date: b.date })} style={{ marginBottom: space.s, padding: 14, borderRadius: radius.l, backgroundColor: t.surface }}>
                  <T v="caption" c="label2">{b.label}</T>
                  <T v="callout" lines={3}>{b.rec.text || ""}</T>
                </Press>
              ))}
            </Section>
          ) : null}
        </KeyboardAwareScrollView>
        </View>
      </GestureDetector>
    </Page>
  );
}

function Line({ at, icon, tint, text, right, wrap, onPress, testID }: { at?: string; icon: IconName; tint?: string; text: string; right?: React.ReactNode; wrap?: boolean; onPress?: () => void; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined} scaleTo={0.99} style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 0.5, borderColor: t.sep }}>
      <Icon name={icon} size={18} color={tint || t.label2} />
      <T v="callout" lines={wrap ? undefined : 1} style={{ flex: 1 }}>{text}</T>
      {right}
      {at ? <T v="caption" c="label2" num>{at}</T> : null}
    </Press>
  );
}

/** The seven days ending near the open one; a dot marks a written day. */
function Days({ day, written }: { day: string; written: Set<string> }) {
  const t = useTheme();
  const end = addDays(day, 3) > today() ? today() : addDays(day, 3);
  return (
    <View style={{ flexDirection: "row", marginTop: space.m }}>
      {Array.from({ length: 7 }, (_, i) => addDays(end, i - 6)).map((d) => {
        const on = d === day, at = new Date(`${d}T12:00:00`);
        return (
          <Press key={d} testID={`strip-${d}`} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`${longDay(d)}${written.has(d) ? ", written" : ""}`} onPress={() => { haptic.tap(); router.setParams({ date: d }); }} scaleTo={0.92}
            style={{ flex: 1, alignItems: "center", gap: 4, minHeight: 64 }}>
            <T v="caption" c={on ? "label" : "label2"}>{at.toLocaleDateString("en-IN", { weekday: "narrow" })}</T>
            <View key={on ? "on" : "off"} style={{ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.accent : "transparent" }}><T v="callout" num style={{ color: on ? t.accentInk : t.label, fontFamily: font.semibold }}>{at.getDate()}</T></View>
            <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: written.has(d) ? t.accent : "transparent" }} />
          </Press>
        );
      })}
    </View>
  );
}
