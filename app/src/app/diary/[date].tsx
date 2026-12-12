// A diary page for one day (docs/plans/diary.md): your words, timed moments, an optional mood, the day in Kozu
// (worked out from your records, never copied), and the same day last month and last year. Swipe sideways for the
// day before or after. Saves as you write and before Kozu locks.
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Share, TextInput, View, useWindowDimensions, type TextInputInstance } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { FadeIn } from "react-native-reanimated";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { chat } from "../../lib/ai";
import { MOODS, dayInKozu, diaryBlocks, diaryMarkdown, editMoment, onThisDay, sortMoments, withBlocks, type DiaryRec } from "../../lib/diary";
import { friendlyError } from "../../lib/errors";
import { aiConfig, saveDiary, saveMoment, useAccounts, useDiaries, useSettings } from "../../lib/hooks";
import { addDays, today } from "../../lib/money";
import { blocksToMarkdown, continueList, fromMarkdown, normaliseMarks, toggleTodoLine } from "../../lib/notes";
import { away, onBeforeLock, useVault } from "../../lib/vault";
import { Icon, type IconName } from "../../ui/Icon";
import { Amount, Card, IconButton, Press, Section, T, haptic } from "../../ui/kit";
import { openMenu } from "../../ui/menu";
import { toast } from "../../ui/toast";
import { font, radius, space, useTheme } from "../../ui/theme";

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

  // Your words: edited as plain text with Markdown marks (# heading, - list, [] to do), stored as note blocks.
  const photos = useMemo(() => diaryBlocks(rec).filter((b) => b.k === "p"), [rec?.id]);
  const [text, setText] = useState(() => blocksToMarkdown(diaryBlocks(rec).filter((b) => b.k !== "p")));
  const dirty = useRef(false);
  const latest = useRef({ text, rec, day });
  latest.current = { text, rec, day };
  useEffect(() => { dirty.current = false; setText(blocksToMarkdown(diaryBlocks(rec).filter((b) => b.k !== "p"))); }, [day]);
  const store = (sync = false) => {
    if (!dirty.current) return;
    dirty.current = false;
    const { text: s, rec: r, day: d } = latest.current;
    const next = withBlocks({ ...(r || { date: d }), date: d } as DiaryRec, [...fromMarkdown(normaliseMarks(s)), ...photos]);
    if (sync) useVault.getState().put("diary", { ...(r || {}), ...next } as any); // put encrypts before its first await
    else saveDiary(next).catch((e) => toast(friendlyError(e, "Could not save the diary. Try again."), { error: true }));
  };
  useEffect(() => { const h = setTimeout(() => store(), 700); return () => clearTimeout(h); }, [text]);
  useEffect(() => onBeforeLock(() => store(true)), []);
  useEffect(() => () => store(), []); // leaving the page (changing day stores first, in go())

  // Typing: Enter continues a list ("- ", "[ ] ", "1. "); away from the box the day shows formatted, with boxes to tick.
  const [focused, setFocused] = useState(false);
  const [caret, setCaret] = useState<{ start: number; end: number } | undefined>(undefined);
  const words = useRef<TextInputInstance>(null);
  const onWords = (s: string) => {
    dirty.current = true;
    const cl = continueList(text, s);
    if (cl) { setText(cl.text); setCaret({ start: cl.caret, end: cl.caret }); }
    else setText(s);
  };
  const tick = (line: number) => { haptic.light(); dirty.current = true; setText((x) => toggleTodoLine(x, line)); };

  const [moment, setMoment] = useState("");
  const addLine = async () => {
    const s = moment.trim();
    if (!s) return;
    setMoment("");
    haptic.light();
    await saveMoment(day, s, "written").catch((e) => toast(friendlyError(e), { error: true }));
  };
  const setMood = (m: number) => {
    haptic.tap();
    saveDiary({ ...(rec || { date: day }), date: day, mood: rec?.mood === m ? undefined : m } as DiaryRec).catch(() => toast("Could not save the mood.", { error: true }));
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

  const go = (n: number) => {
    const next = addDays(day, n);
    if (next > today()) return;
    store();
    haptic.tap();
    router.setParams({ date: next });
  };
  const swipe = Gesture.Pan().activeOffsetX([-40, 40]).failOffsetY([-14, 14]).onEnd((e) => {
    if (e.translationX > 90) scheduleOnRN(go, -1);
    else if (e.translationX < -90) scheduleOnRN(go, 1);
  });

  const share = async () => {
    store();
    const md = diaryMarkdown([{ ...(rec || { date: day }), blocks: [...fromMarkdown(normaliseMarks(text))] } as DiaryRec]);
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
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 6, paddingHorizontal: space.m, paddingBottom: 4 }}>
        <IconButton icon="back" label="Back" onPress={() => { store(); router.back(); }} />
        <View style={{ flex: 1 }} />
        <IconButton testID="diary-month" icon="calendar" label="All days" onPress={() => { store(); router.push("/diary"); }} />
        <IconButton icon="share" label="Share this day" onPress={share} />
      </View>
      <GestureDetector gesture={swipe}>
        <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: insets.bottom + 60, maxWidth: 760, width: "100%", alignSelf: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", marginTop: space.s }}>
            <View style={{ flex: 1 }}>
              <T v="footnote" c="label2">{day === today() ? "Today" : day === addDays(today(), -1) ? "Yesterday" : "Diary"}</T>
              <T v="title" testID="diary-date">{longDay(day)}</T>
            </View>
            <IconButton icon="left" label="Day before" size={36} onPress={() => go(-1)} />
            <IconButton icon="right" label="Day after" size={36} tint={day < today() ? t.label : t.label3} onPress={() => go(1)} />
          </View>

          {/* Mood: optional, five faces */}
          <View accessibilityRole="radiogroup" accessibilityLabel="Mood" style={{ flexDirection: "row", gap: 8, marginTop: space.m }}>
            {MOODS.map((label, i) => {
              const on = rec?.mood === i + 1;
              return (
                <Press key={label} testID={`mood-${i + 1}`} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={label} onPress={() => setMood(i + 1)} scaleTo={0.9}
                  style={{ flex: 1, height: 44, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.accentSoft : t.surface }}>
                  <Icon name={`mood${i + 1}` as IconName} size={22} color={on ? t.accent : t.label3} weight={on ? "fill" : "regular"} />
                </Press>
              );
            })}
          </View>

          {/* Your words */}
          <View style={{ marginTop: space.m, backgroundColor: t.surface, borderRadius: radius.l, padding: 14, minHeight: 140 }}>
            {!focused && text.trim() ? (
              <Press testID="diary-words-view" scaleTo={1} accessibilityLabel="Edit your words" onPress={() => { setFocused(true); setTimeout(() => words.current?.focus(), 30); }} style={{ minHeight: 112 }}>
                <DiaryWords text={text} onTick={tick} />
              </Press>
            ) : (
            <TextInput
              ref={words}
              testID="diary-words"
              value={text}
              selection={caret}
              onSelectionChange={() => caret && setCaret(undefined)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onChangeText={onWords}
              placeholder={"How was the day? Write or use the keyboard mic.\n# heading   - list   [] to do"}
              placeholderTextColor={t.label3}
              selectionColor={t.accent}
              multiline
              scrollEnabled={false}
              textAlignVertical="top"
              style={{ color: t.label, fontFamily: font.regular, fontSize: 17, lineHeight: 25, minHeight: 112 }}
            />
            )}
            {cfg ? (
              <Press testID="diary-ai" onPress={writeMyDay} disabled={writing} scaleTo={0.96}
                style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: t.accentSoft, marginTop: 8 }}>
                <Icon name="sparkle" size={15} color={t.accent} />
                <T v="label" c="accent">{writing ? "Writing..." : "Write my day"}</T>
              </Press>
            ) : null}
          </View>
          {draft !== null ? (
            <Animated.View entering={FadeIn} style={{ marginTop: space.s, padding: 14, borderRadius: radius.l, borderWidth: 1, borderColor: t.accent + "55", gap: 10 }}>
              <T v="caption" c="label2">Kozu AI's draft. Nothing is kept until you tap Keep.</T>
              <T v="callout" style={{ lineHeight: 24 }}>{draft || "..."}</T>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Press testID="diary-ai-keep" disabled={writing || !draft} onPress={() => { dirty.current = true; setText((s) => [s.trim(), draft!.trim()].filter(Boolean).join("\n\n")); setDraft(null); haptic.success(); }}
                  style={{ height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: t.accent, justifyContent: "center" }}>
                  <T v="label" style={{ color: t.accentInk }}>Keep</T>
                </Press>
                <Press onPress={() => setDraft(null)} style={{ height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: t.fill, justifyContent: "center" }}>
                  <T v="label">Discard</T>
                </Press>
              </View>
            </Animated.View>
          ) : null}

          {/* Moments */}
          <Section title="Moments">
            <Card pad={false}>
              {sortMoments(rec?.moments).map((m) => (
                editing?.id === m.id ? (
                  <TextInput key={m.id} autoFocus value={editing.text} onChangeText={(s) => setEditing({ id: m.id, text: s })} onSubmitEditing={saveEdit} onBlur={saveEdit}
                    style={{ minHeight: 48, paddingHorizontal: 16, color: t.label, fontFamily: font.regular, fontSize: 16 }} />
                ) : (
                  <Press key={m.id} testID={`moment-${m.at}`} onLongPress={() => momentMenu(m.id, m.text)} onPress={() => momentMenu(m.id, m.text)} scaleTo={0.99}
                    style={{ flexDirection: "row", gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 0.5, borderColor: t.sep }}>
                    <T v="footnote" c="label2" num style={{ width: 44, marginTop: 2 }}>{m.at}</T>
                    <T v="callout" style={{ flex: 1 }}>{m.text}</T>
                    {m.source && m.source !== "written" ? <Icon name={m.source === "voice" ? "mic" : m.source === "scan" ? "scan" : "sms"} size={14} color={t.label3} /> : null}
                  </Press>
                )
              ))}
              <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 16, paddingRight: 6 }}>
                <TextInput testID="moment-add" value={moment} onChangeText={setMoment} onSubmitEditing={addLine} returnKeyType="done" blurOnSubmit={false}
                  placeholder="Add a moment (time is now)" placeholderTextColor={t.label3}
                  style={{ flex: 1, minHeight: 48, color: t.label, fontFamily: font.regular, fontSize: 16 }} />
                {moment.trim() ? <IconButton icon="add" label="Add moment" size={36} onPress={addLine} /> : null}
              </View>
            </Card>
          </Section>

          {/* The day in Kozu: from your records */}
          {kozu.entries.length || kozu.notes.length || kozu.counts.length || kozu.cards.length ? (
            <Section title="The day in Kozu">
              <Card>
                {kozu.entries.length ? (
                  <View style={{ flexDirection: "row", gap: space.l, marginBottom: space.s }}>
                    <View style={{ flex: 1 }}><T v="caption" c="label2">Spent</T><Amount value={kozu.spent} v="headline" /></View>
                    <View style={{ flex: 1 }}><T v="caption" c="label2">Got</T><Amount value={kozu.earned} v="headline" c="green" /></View>
                    <View style={{ flex: 1 }}><T v="caption" c="label2">Moved</T><Amount value={kozu.moved} v="headline" c="label2" /></View>
                  </View>
                ) : null}
                {kozu.entries.slice(0, 30).map((e) => (
                  <Press key={e.id} onPress={() => router.push({ pathname: "/entry", params: { id: e.id } })} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40 }}>
                    <Icon name={e.kind === "income" ? "in" : e.kind === "transfer" ? "move" : "out"} size={16} color={e.kind === "income" ? t.green : t.label2} />
                    <T v="callout" lines={1} style={{ flex: 1 }}>{e.note || e.category || (e.kind === "transfer" ? `${name(e.from)} → ${name(e.to)}` : "Entry")}</T>
                    <Amount value={e.amount} v="callout" />
                  </Press>
                ))}
                {kozu.counts.map((c) => <Line key={c.id} icon="count" text="Cash counted" right={<Amount value={c.total} v="callout" />} />)}
                {kozu.notes.map((n) => <Line key={n.id} icon="notes" text={`${n.made ? "Note made" : "Note edited"}: ${n.title}`} onPress={() => router.push({ pathname: "/note/[id]", params: { id: n.id } })} />)}
                {kozu.cards.map((c) => <Line key={c.id} icon="card" text={`Added to wallet: ${c.name}`} onPress={() => router.push({ pathname: "/card/[id]", params: { id: c.id } })} />)}
              </Card>
            </Section>
          ) : null}

          {/* On this day */}
          {back.length ? (
            <Section title="On this day">
              {back.map((b) => (
                <Press key={b.date} onPress={() => { store(); router.setParams({ date: b.date }); }} style={{ marginBottom: space.s, padding: 14, borderRadius: radius.l, backgroundColor: t.surface }}>
                  <T v="caption" c="label2">{b.label}</T>
                  <T v="callout" lines={3}>{b.rec.text || ""}</T>
                </Press>
              ))}
            </Section>
          ) : null}
        </KeyboardAwareScrollView>
      </GestureDetector>
    </View>
  );
}

function Line({ icon, text, right, onPress }: { icon: IconName; text: string; right?: React.ReactNode; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Press onPress={onPress} disabled={!onPress} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 40 }}>
      <Icon name={icon} size={16} color={t.label2} />
      <T v="callout" lines={1} style={{ flex: 1 }}>{text}</T>
      {right}
    </Press>
  );
}

/** The day's words, formatted: "# " headings, "- " bullets, "1. " numbers and "[ ] " boxes you can tick. */
function DiaryWords({ text, onTick }: { text: string; onTick: (line: number) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: 2 }}>
      {text.split("\n").map((raw, n) => {
        const pad = (/^\s*/.exec(raw)![0].length >> 1) * 18;
        const l = raw.trim();
        let m: RegExpExecArray | null;
        if ((m = /^(#{1,3})\s+(.*)$/.exec(l))) return <T key={n} v={m[1].length === 1 ? "title3" as any : "headline"} style={{ marginTop: 6 }}>{m[2]}</T>;
        if ((m = /^(?:[-*+•]\s+)?\[( |x|X)?\]\s?(.*)$/.exec(l))) {
          const done = (m[1] || "").toLowerCase() === "x";
          return (
            <Press key={n} testID={`diary-todo-${n}`} onPress={() => onTick(n)} scaleTo={0.98} accessibilityRole="checkbox" accessibilityState={{ checked: done }} hitSlop={4}
              style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 3, marginLeft: pad }}>
              <Icon name={done ? "checkCircle" : "circle"} size={21} color={done ? t.green : t.label3} />
              <T v="body" style={{ flex: 1, color: done ? t.label3 : t.label, textDecorationLine: done ? "line-through" : "none" }}>{m[2]}</T>
            </Press>
          );
        }
        if ((m = /^[-*•]\s+(.*)$/.exec(l))) return (
          <View key={n} style={{ flexDirection: "row", gap: 10, marginLeft: pad + 4 }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.label2, marginTop: 10 }} />
            <T v="body" style={{ flex: 1 }}>{m[1]}</T>
          </View>
        );
        if ((m = /^(\d+[.)])\s+(.*)$/.exec(l))) return (
          <View key={n} style={{ flexDirection: "row", gap: 8, marginLeft: pad }}>
            <T v="body" c="label2" num style={{ minWidth: 22, textAlign: "right" }}>{m[1]}</T>
            <T v="body" style={{ flex: 1 }}>{m[2]}</T>
          </View>
        );
        return l ? <T key={n} v="body" style={{ marginLeft: pad, lineHeight: 25 }}>{l}</T> : <View key={n} style={{ height: 10 }} />;
      })}
    </View>
  );
}
