// Today: the money diary. What you hold and whose it is, today's page of entries, the places that
// changed, and a box to write or speak the day in your own words.
import { useBills } from "../../lib/billstore";
import { BillRow } from "../bills";
import { inIndia } from "../../lib/currency";
import { usePullRefresh } from "../../lib/refresh";
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTabs } from "../../lib/tabs";
import { FlatList, ScrollView, TextInput, View, AppState, useWindowDimensions, type TextInputInstance } from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import { useAnimatedStyle, useSharedValue, withSpring, withTiming, useReducedMotion, Easing } from "react-native-reanimated";
import { insights, spentByDay, weekPageDays, weekPageOf } from "../../lib/insights";
import { nextSteps } from "../../lib/ipo";
import { DatePicker } from "../../ui/DatePicker";
import { Logo } from "../../ui/Logo";
import { aiConfig, saveMoment, saveProposals, saveSettings, useBalances, useDiary, useIpos, usePending, useRecurring, useSettings } from "../../lib/hooks";
import { describe, dueRecurring, upcomingRecurring, upcomingTotals } from "../../lib/recurring";
import { flushWriting, loadWriting, noteWriting, saveWriting, useVault } from "../../lib/vault";
import { Button } from "../../ui/kit";
import { type Account, addDays, dayPage, flowOf, isLiquid, today, totals } from "../../lib/money";
import { readWords, recentTxns } from "../../lib/read";
import { FORM_LABEL, guessForm, readForm } from "../../lib/fill";
import { formFromWords, openForm } from "../FillBox";
import { parseDiary } from "../../lib/parse";
import { useDraft } from "../../lib/draft";
import { checkSms } from "../../lib/capture";
import { Icon } from "../../ui/Icon";
import { Amount, Card, IconButton, Press, Section, T, TapToType, haptic, usePrivacy, Empty, rupees } from "../../ui/kit";
import { formatMoney, hiddenMoney, txnCurrency } from "../../lib/currency";
import { EntryRow, PlaceTile, WhoseBar } from "../../ui/money";
import { Fab, Screen } from "../../ui/Screen";
import { toast } from "../../ui/toast";
import { openMenu } from "../../ui/menu";
import { friendlyError } from "../../lib/errors";
import { moveId } from "../../lib/order";
import { font, radius, space, useTheme } from "../../ui/theme";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function dayTitle(key: string) {
  const t = today();
  if (key === t) return "Today";
  if (key === addDays(t, -1)) return "Yesterday";
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${DAYS[dt.getDay()].slice(0, 3)}, ${d} ${MONTHS[m - 1].slice(0, 3)}`;
}
export function dayKicker(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${DAYS[dt.getDay()]}, ${d} ${MONTHS[m - 1]}${y !== new Date().getFullYear() ? " " + y : ""}`;
}

/** One quiet line when an IPO needs something today. */
function IpoToday() {
  const t = useTheme();
  const list = useIpos();
  const steps = useMemo(() => nextSteps(list, today()).filter((s) => s.kind !== "collect"), [list]);
  if (!steps.length) return null;
  const s = steps[0];
  const say = { close: "closes today", check: "check the allotment", sell: "listed. Sold it?", collect: "" }[s.kind];
  return (
    <Press testID="ipo-banner" onPress={() => (steps.length > 1 ? router.push("/ipo") : router.push({ pathname: "/ipo/[id]", params: { id: s.ipo } }))} style={{ marginTop: space.m, flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: radius.l, backgroundColor: t.accentSoft }}>
      <Icon name="invest" size={22} color={t.accent} />
      <T v="callout" style={{ flex: 1 }}>{s.name}: {say}{steps.length > 1 ? ` · ${steps.length - 1} more` : ""}</T>
      <Icon name="right" size={16} color={t.accent} />
    </Press>
  );
}

export default function TodayScreen() {
  const t = useTheme();
  const { accounts, txns, bal } = useBalances();
  const settings = useSettings();
  const pending = usePending();
  const day = useDraft((s) => s.day);
  const setDay = useDraft((s) => s.setDay);
  const diary = useDiary(day);
  const hide = usePrivacy((s) => s.hide);
  const togglePrivacy = usePrivacy((s) => s.toggle);
  const page = useMemo(() => dayPage(accounts, txns, day), [accounts, txns, day]);
  const [picking, setPicking] = useState(false);
  const marks = useMemo(() => spentByDay(txns), [txns]);
  const [only, setOnly] = useState<null | "income" | "expense" | "transfer">(null);
  useEffect(() => setOnly(null), [day]);
  const shown = only ? page.entries.filter((e) => flowOf(e, accounts) === only) : page.entries;
  const summaryAccounts = useMemo(() => accounts.filter((a) => !isLiquid(a) || !a.excludeFromTodayBalance), [accounts]);
  const tot = useMemo(() => totals(summaryAccounts, page.closing), [summaryAccounts, page]);
  const places = accounts.filter((a) => !a.archived && !a.hideOnToday && isLiquid(a));
  const pull = usePullRefresh();

  const refreshSms = async () => {
    try {
      const n = await checkSms(settings, accounts, txns);
      if (n) toast(`${n} new from bank messages`);
    } catch {}
  };
  useEffect(() => {
    refreshSms();
    const sub = AppState.addEventListener("change", (s) => s === "active" && refreshSms());
    return () => sub.remove();
  }, [settings.smsOn]);

  return (
    <Screen topButtons={3}
      testID="today"
      title={dayTitle(day)}
      kicker={dayKicker(day)}
      onTitlePress={() => { haptic.tap(); setPicking(true); }}
      titleLabel={`${dayKicker(day)}. Choose a date`}
      {...pull}>
      <WeekStrip txns={txns} day={day} setDay={setDay} hide={hide} />
      <DatePicker visible={picking} onClose={() => setPicking(false)} mode="day" value={day} onPick={setDay} marks={hide ? undefined : marks} />

      {/* What I hold: swipe sideways to move between days */}
      <SwipeDay day={day} setDay={setDay}>
      <Card testID="inhand" pad={false}>
        <View style={{ padding: space.l }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <T v="footnote" c="label2" style={{ flex: 1 }}>{day === today() ? "In hand now" : "In hand that night"}</T>
          {day !== today() ? (
            <Press onPress={() => { haptic.tap(); setDay(today()); }} style={{ paddingHorizontal: 12, height: 30, borderRadius: 15, backgroundColor: t.accentSoft, justifyContent: "center", marginRight: 6 }}>
              <T v="label" c="accent">Today</T>
            </Press>
          ) : null}
        </View>
        <Press onPress={() => { haptic.tap(); useTabs.getState().go("khata"); }} scaleTo={0.98} accessibilityLabel="Open Khata">
          <Amount testID="inhand-amount" value={tot.inHand} v="hero" roll style={{ marginTop: 2 }} />
        </Press>
        <WhoseBar accounts={summaryAccounts} bal={page.closing} />
        <View style={{ flexDirection: "row", marginTop: space.l, gap: space.l }}>
          <Stat label="In" value={page.income} c="green" on={only === "income"} onPress={() => setOnly(only === "income" ? null : "income")} />
          <Stat label="Out" value={page.expense} c="label" on={only === "expense"} onPress={() => setOnly(only === "expense" ? null : "expense")} />
          <Stat label="Moved" value={page.moved} c="label2" on={only === "transfer"} onPress={() => setOnly(only === "transfer" ? null : "transfer")} />
        </View>
        </View>
      </Card>
      </SwipeDay>

      {/* Places: an even grid that always fits the screen; "Add" is the last cell */}
      <Places places={places} closing={page.closing} />

      {/* Bank messages waiting */}
      {pending.length ? (
        <Press testID="inbox-banner" onPress={() => router.push("/inbox")} style={{ marginTop: space.m, flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: radius.l, backgroundColor: t.accentSoft }}>
          <Icon name="sms" size={22} color={t.accent} />
          <T v="callout" style={{ flex: 1 }}>{pending.length} from bank messages</T>
          <T v="label" c="accent">Review</T>
        </Press>
      ) : null}

      {/* Repeating entries that are due (rent, EMI, SIP...) */}
      {day === today() ? <BillsDue /> : null}
      {day === today() ? <DueList accounts={accounts} /> : null}

      {/* IPO: closing, allotment and listing days */}
      {day === today() ? <IpoToday /> : null}

      {/* Write the day */}
      <Composer day={day} />

      {/* What Kozu noticed, and questions for your AI */}
      <ForYou txns={txns} day={day} hide={hide} />

      {/* The day's page */}
      <Section title={only ? `Entries · ${only === "income" ? "In" : only === "expense" ? "Out" : "Moved"}` : "Entries"}
        action={only ? "Show all" : page.entries.length ? "Count cash" : undefined} onAction={() => (only ? setOnly(null) : router.push("/count"))}>
        {shown.length ? (
          <Card pad={false}>
            {shown.map((e, i) => <EntryRow testID={`entry-${i}`} key={e.id} t={e} accounts={accounts} last={i === shown.length - 1} />)}
          </Card>
        ) : only ? (
          <Card><T v="footnote" c="label3" center>None on this day.</T></Card>
        ) : (
          <Card>
            <Empty icon="today" title="Nothing on this page yet" sub={`Try: ${inIndia() ? "450 petrol cash" : "45 fuel cash"}`} />
          </Card>
        )}
      </Section>

      {/* Places that changed today */}
      {page.changed.length ? (
        <Section title="Closing">
          <Card pad={false}>
            {page.changed.map((c, i) => (
              <View key={c.account.id} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, paddingVertical: 12, borderBottomWidth: i === page.changed.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
                <T v="callout" style={{ flex: 1 }} lines={1}>{c.account.name}</T>
                <Amount currency={c.account.currency} value={c.open} v="footnote" c="label2" />
                <Icon name="right" size={14} color={t.label3} style={{ marginHorizontal: 6 }} />
                <Amount currency={c.account.currency} value={c.close} v="callout" style={{ fontFamily: font.semibold, minWidth: 90, textAlign: "right" }} />
              </View>
            ))}
          </Card>
        </Section>
      ) : null}

      {/* Words of the day */}
      {diary?.text ? (
        <Section title="Diary" action="Open" onAction={() => router.push({ pathname: "/diary/[date]", params: { date: day } })}>
          <Press testID="today-diary" onPress={() => router.push({ pathname: "/diary/[date]", params: { date: day } })} scaleTo={0.99}>
            <Card>
              <T v="callout" lines={8} style={{ lineHeight: 25 }}>{diary.text}</T>
            </Card>
          </Press>
        </Section>
      ) : null}
    </Screen>
  );
}

/** In / Out / Moved: tap to show only those entries below; tap again for all. */
function Stat({ label, value, c, on, onPress }: { label: string; value: number; c: "green" | "label" | "label2"; on: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Press testID={`stat-${label}`} onPress={() => { haptic.tap(); onPress(); }} scaleTo={0.95} accessibilityState={{ selected: on }}
      style={{ flex: 1, marginHorizontal: -8, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, backgroundColor: on ? t.surface : "transparent" }}>
      <T v="caption" c={on ? "accent" : "label2"}>{label}</T>
      <Amount value={value} v="headline" c={c} short={Math.abs(value) >= 1e5} />
    </Press>
  );
}

function Composer({ day }: { day: string }) {
  const t = useTheme();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const input = useRef<TextInputInstance>(null);
  const { accounts } = useBalances();
  const settings = useSettings();
  // Live reading while typing (on the phone, instant): what Kozu understood, before you send it.
  const [quiet, setQuiet] = useState("");
  const has = !!text.trim();
  // Unsent writing survives a sudden close: noted on every change, stored encrypted shortly after (and on lock).
  useEffect(() => { loadWriting().then((v) => v && setText((cur) => cur || v)); }, []);
  useEffect(() => { noteWriting(text); const h = setTimeout(flushWriting, 400); return () => clearTimeout(h); }, [text]);
  // Kozu AI or the quick reader: Kozu suggests (long or unclear -> AI), a tap on the chip decides.
  const [aiPick, setAiPick] = useState<boolean | null>(null);
  const hasAi = !!aiConfig(settings);
  useEffect(() => { useTabs.getState().setWriting(has); return () => useTabs.getState().setWriting(false); }, [has]);
  useEffect(() => { const h = setTimeout(() => setQuiet(text), 220); return () => clearTimeout(h); }, [text]);
  const live = useMemo(() => (quiet.trim().length > 2 ? parseDiary(quiet, accounts, day, recentTxns(day)) : null), [quiet, accounts, day]);
  const form = useMemo(() => guessForm(quiet), [quiet]);
  const autoAi = !!live && (live.story || live.unsure.length > 0 || (!live.entries.length && /\d/.test(quiet)));
  const useAi = aiPick ?? autoAi;
  const nameOf = (id?: string) => (id?.startsWith("new:") ? id.slice(4) : accounts.find((a) => a.id === id)?.name || "");
  const send = async () => {
    const s = text.trim();
    if (!s) return;
    if (formFromWords(s, accounts)) { setText(""); setAiPick(null); saveWriting(""); input.current?.blur(); return; }
    setBusy(true);
    try {
      const r = await readWords(s, accounts, day, settings, (e) => toast("Kozu AI not reached. Using the quick reader.", { error: true }), hasAi ? useAi : false);
      useDraft.getState().set({ aiAlt: undefined, aiNote: undefined, proposals: r.entries, words: r.words, text: s, source: "diary", photo: undefined, pendingIds: [], refining: !!(r as any).refining });
      setText("");
      setAiPick(null);
      saveWriting("");
      input.current?.blur();
      router.push("/review");
    } finally {
      setBusy(false);
    }
  };
  // Hold send: keep the words as a diary moment only, with no money reading.
  const diaryOnly = () => {
    const s = text.trim();
    if (!s) return;
    haptic.medium();
    openMenu({ title: "Keep as", items: [{ label: "Diary only", icon: "diary", testID: "diary-only", onPress: async () => {
      try {
        await saveMoment(day, s, "written");
        setText(""); saveWriting(""); input.current?.blur();
        toast("Added to the diary", { action: { label: "Open", run: () => router.push({ pathname: "/diary/[date]", params: { date: day } }) } });
      } catch (e) { toast(friendlyError(e, "Could not save to the diary."), { error: true }); }
    } }, { label: "Read for money", icon: "send", onPress: send }] });
  };
  return (
    <Animated.View entering={FadeIn} style={{ marginTop: space.m, backgroundColor: t.surface, borderRadius: radius.l, padding: 6, paddingLeft: 16 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
        <TapToType typing={typing} start={() => input.current?.focus()}>
        <TextInput
          testID="composer"
          ref={input}
          value={text}
          onChangeText={setText}
          placeholder={inIndia() ? "Petrol 450 cash, Rahul ko 2000 diye" : "Fuel 45 cash, lent Sam 200"}
          placeholderTextColor={t.label3}
          selectionColor={t.accent}
          multiline
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          style={{ color: t.label, fontFamily: font.regular, fontSize: 17, lineHeight: 24, paddingVertical: 12, maxHeight: 160 }}
        />
        </TapToType>
        {text.trim() ? (
          <Press testID="composer-send" accessibilityRole="button" accessibilityLabel="Add to diary. Hold for diary only" onPress={send} onLongPress={diaryOnly} delayLongPress={350} scaleTo={0.9}
            style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }}>
            <Icon name="send" size={20} color={t.accentInk} />
          </Press>
        ) : (
          <IconButton testID="composer-mic" icon="mic" label="Speak" bg={t.accentSoft} tint={t.accent} size={44} onPress={() => router.push({ pathname: "/capture", params: { voice: "1" } })} />
        )}
      </View>
      {form ? (
        <Press testID="composer-form" onPress={() => { haptic.tap(); openForm(readForm(form.kind, text, today(), accounts), text); setText(""); saveWriting(""); input.current?.blur(); }} scaleTo={0.96} accessibilityRole="button"
          hitSlop={6} style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 18, marginBottom: 8, backgroundColor: t.accentSoft }}>
          <Icon name="ask" size={15} color={t.accent} />
          <T v="footnote" c="accent" style={{ fontFamily: font.semibold }}>{form.kind === "note" && /rem|yaad|yad/i.test(quiet) ? "Set the reminder" : `Fill ${form.kind === "ipo" || form.kind === "holding" ? "an" : "a"} ${form.kind === "ipo" ? "IPO" : FORM_LABEL[form.kind].toLowerCase()}`}</T>
        </Press>
      ) : null}
      {has && hasAi ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 8, paddingRight: 8 }}>
          <Press testID="composer-ai" onPress={() => { haptic.tap(); setAiPick(!useAi); }} scaleTo={0.95} accessibilityRole="switch" accessibilityState={{ checked: useAi }} accessibilityLabel="Read with Kozu AI"
            hitSlop={6} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: useAi ? t.accent : t.fill }}>
            <Icon name="ask" size={15} color={useAi ? t.accentInk : t.label2} />
            <T v="footnote" style={{ fontFamily: font.semibold, color: useAi ? t.accentInk : t.label2 }}>Kozu AI</T>
          </Press>
          <T v="footnote" c="label3" style={{ flex: 1 }} lines={1}>{useAi ? (live?.story ? "Reads the whole story, in order" : "Reads it with Kozu AI") : "Quick reader, on the phone"}</T>
        </View>
      ) : null}
      {live?.story && !hasAi ? (
        <Animated.View entering={FadeIn.duration(140)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 10, paddingRight: 8 }}>
          <Icon name="ask" size={15} color={t.accent} />
          <T v="footnote" c="label2" style={{ flex: 1 }}>Long story. Check each entry, or connect Kozu AI.</T>
        </Animated.View>
      ) : live?.story ? null : live && (live.entries.length || live.unsure.length) ? (
        <Animated.View entering={FadeIn.duration(140)} style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingBottom: 8, paddingRight: 8 }}>
          {live.entries.slice(0, 6).map((e, i) => {
            const inn = e.kind === "income" || (e.kind === "transfer" && nameOf(e.from) && accounts.find((a) => a.id === e.from && (a.kind === "person" || a.kind === "business")));
            const where = e.kind === "expense" ? nameOf(e.from) : e.kind === "income" ? nameOf(e.to) : `${nameOf(e.from) || "?"} → ${nameOf(e.to) || "?"}`;
            return (
              <View key={i} testID={`live-${i}`} style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, height: 28, borderRadius: 14, backgroundColor: t.fill }}>
                <T v="footnote" c={inn ? "green" : "label"} style={{ fontFamily: font.semibold }}>{inn ? "+" : e.kind === "expense" ? "−" : ""}{formatMoney(Math.round(e.amount), txnCurrency(e, accounts))}</T>
                <T v="footnote" c="label2" lines={1}>{[e.category && e.kind !== "transfer" ? e.category : "", where].filter(Boolean).join(" · ")}</T>
              </View>
            );
          })}
          {live.unsure.length ? <T v="footnote" c="orange" style={{ alignSelf: "center" }}>{live.unsure.length} unclear{hasAi && useAi ? ": Kozu AI will read it" : ""}</T> : null}
        </Animated.View>
      ) : null}
      {busy ? <Animated.View entering={FadeIn.duration(120)} style={{ position: "absolute", inset: 0, borderRadius: radius.l, backgroundColor: t.solid + "E6", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 10 }}><Logo size={30} loading shadow={false} /><T v="sub" c="label2">Reading</T></Animated.View> : null}
    </Animated.View>
  );
}

/** Card bills to pay within a week, or late. Nothing here on any other day. */
function BillsDue() {
  const list = useBills(), india = inIndia();
  const near = useMemo(() => (india ? list.filter((s) => s.left && s.days != null && s.days <= 7) : []), [list, india]);
  if (!near.length) return null;
  return (
    <Section title="Card bills" action={near.length > 3 ? "See all" : undefined} onAction={() => router.push("/bills")}>
      <Card pad={false}>{near.slice(0, 3).map((s, i) => <BillRow key={s.key} s={s} last={i === Math.min(near.length, 3) - 1} />)}</Card>
    </Section>
  );
}

function DueList({ accounts }: { accounts: any[] }) {
  const t = useTheme();
  const list = useRecurring();
  const due = useMemo(() => dueRecurring(list, today()), [list]);
  const soon = useMemo(() => upcomingRecurring(list, today(), 7), [list]);
  const hide = usePrivacy((s) => s.hide);
  if (!due.length && !soon.length) return null;
  const going = upcomingTotals(soon).out;
  const toggleAuto = async (r: any) => {
    haptic.tap();
    await useVault.getState().put("recurring", { ...r, auto: !r.auto } as any);
    toast(r.auto ? "Kozu will ask first" : "Added by itself on the day");
  };
  const book = async (i: number, skip: boolean) => {
    const { r, date } = due[i];
    if (!skip) await saveProposals([{ kind: r.kind, amount: r.amount, from: r.from, to: r.to, category: r.category, note: r.note, date, confidence: "high", text: "" }], "manual");
    await useVault.getState().put("recurring", { ...r, last: date } as any);
    haptic.success();
    toast(skip ? "Skipped" : "Added");
  };
  return (
    <>
    {due.length ? <Section title="Due">
      <Card pad={false}>
        {due.slice(0, 5).map(({ r, date }, i) => (
          <View key={r.id + date} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: space.l, paddingRight: 10, paddingVertical: 12, borderBottomWidth: i === Math.min(due.length, 5) - 1 ? 0 : 0.5, borderColor: t.sep }}>
            <Icon name="repeat" size={20} color={t.accent} />
            <View style={{ flex: 1 }}>
              <T v="callout" lines={1}>{r.note || r.category || "Repeat"}</T>
              <T v="footnote" c="label2" lines={1}>{date === today() ? "Today" : date.slice(8) + "/" + date.slice(5, 7)} · {describe(r)}</T>
            </View>
            <Amount value={r.kind === "expense" ? -r.amount : r.amount} sign={r.kind !== "transfer"} c={r.kind === "income" ? "green" : "label"} />
            <Button testID={`due-add-${i}`} title="Add" small onPress={() => book(i, false)} />
            <IconButton icon="close" label="Skip this time" size={34} onPress={() => book(i, true)} />
          </View>
        ))}
      </Card>
    </Section> : null}
    {soon.length ? <Section title={going ? `Coming up · ${hide ? hiddenMoney() : rupees(going)} out` : "Coming up"}>
      <Card pad={false}>
        {soon.slice(0, 4).map(({ r, date }, i) => (
          <View key={r.id + date} testID={`soon-${i}`} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: space.l, paddingRight: 6, minHeight: 52, borderBottomWidth: i === Math.min(soon.length, 4) - 1 ? 0 : 0.5, borderColor: t.sep }}>
            <Icon name="calendar" size={20} color={t.label2} />
            <View style={{ flex: 1 }}>
              <T v="callout" lines={1}>{r.note || r.category || "Repeat"}</T>
              <T v="footnote" c="label2" lines={1}>{date === addDays(today(), 1) ? "Tomorrow" : date.slice(8) + "/" + date.slice(5, 7)}</T>
            </View>
            <Amount value={r.kind === "expense" ? -r.amount : r.amount} sign={r.kind !== "transfer"} c={r.kind === "income" ? "green" : "label"} />
            <IconButton icon="bolt" label={r.auto ? "Added by itself. Tap to ask first" : "Add by itself on the day"} size={40} tint={r.auto ? t.accent : t.label3} onPress={() => toggleAuto(r)} />
          </View>
        ))}
      </Card>
    </Section> : null}
    </>
  );
}

/** Horizontal swipe on the hero: the card follows the finger, then the day changes. */
function SwipeDay({ day, setDay, children }: { day: string; setDay: (d: string) => void; children: React.ReactNode }) {
  const x = useSharedValue(0);
  const reduced = useReducedMotion();
  const canNext = day < today();
  const go = (dir: number) => {
    haptic.light();
    setDay(addDays(day, dir));
  };
  const pan = Gesture.Pan()
    .activeOffsetX([-14, 14])
    .failOffsetY([-12, 12])
    .onUpdate((e) => {
      const dx = e.translationX;
      // rubber band where there is no next day
      x.set(dx < 0 && !canNext ? dx * 0.25 : dx * 0.9);
    })
    .onEnd((e) => {
      const dx = e.translationX;
      const fling = Math.abs(e.velocityX) > 600;
      const dir = dx > 0 ? -1 : 1; // swipe right = the day before
      if ((Math.abs(dx) > 70 || fling) && (dir === -1 || canNext)) {
        scheduleOnRN(go, dir);
        x.set(-dir * 40);
        x.set(withSpring(0, { duration: 380, dampingRatio: 0.85, velocity: e.velocityX }));
      } else x.set(withSpring(0, { duration: 320, dampingRatio: 0.8, velocity: e.velocityX }));
    });
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }, { rotate: `${x.get() / 90}deg` }], opacity: 1 - Math.min(Math.abs(x.get()) / 600, 0.25) }));
  if (reduced) return <>{children}</>;
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={style}>{children}</Animated.View>
    </GestureDetector>
  );
}

/** The week, iOS Calendar style: weekday letters, dates in circles (the chosen day filled, today in accent),
 *  and a dot under days with spending that grows with the amount. Swipe right for earlier weeks, left to come
 *  back; one week per page. While a finger is on it the tab pager waits (useTabs.hold), so the two never fight. */
function WeekStrip({ txns, day, setDay, hide }: { txns: any[]; day: string; setDay: (d: string) => void; hide: boolean }) {
  const end = today();
  const byDay = useMemo(() => spentByDay(txns), [txns]);
  const oldest = useMemo(() => txns.reduce((o: string, x: any) => (x.date && x.date < o ? x.date : o), end), [txns, end]);
  const pages = Math.max(53, weekPageOf(oldest, end) + 2, weekPageOf(day, end) + 2);
  const [w, setW] = useState(0);
  const list = useRef<FlatList<number>>(null);
  const page = useRef(weekPageOf(day, end));
  const setHold = useTabs((s) => s.setHold);
  // A day picked elsewhere (calendar, day swipe): bring its week into view.
  useEffect(() => {
    const p = weekPageOf(day, end);
    if (w && p !== page.current) {
      const near = Math.abs(p - page.current) < 6;
      page.current = p;
      list.current?.scrollToIndex({ index: pages - 1 - p, animated: near });
    }
  }, [day, w, pages]);
  const data = useMemo(() => Array.from({ length: pages }, (_, i) => i), [pages]);
  return (
    <View testID="week-strip" onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ marginBottom: space.m, marginTop: -space.s, minHeight: 66 }}
      onTouchStart={() => setHold(true)} onTouchEnd={() => setHold(false)} onTouchCancel={() => setHold(false)}>
      {w ? (
        <FlatList
          ref={list}
          data={data}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={pages - 1 - weekPageOf(day, end)}
          getItemLayout={(_, i) => ({ length: w, offset: w * i, index: i })}
          windowSize={3}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          keyExtractor={(i) => String(i)}
          onMomentumScrollEnd={(e) => { page.current = pages - 1 - Math.round(e.nativeEvent.contentOffset.x / w); setHold(false); }}
          renderItem={({ item }) => <WeekPage days={weekPageDays(pages - 1 - item, end)} byDay={byDay} day={day} setDay={setDay} hide={hide} width={w} />}
        />
      ) : null}
    </View>
  );
}

function WeekPage({ days, byDay, day, setDay, hide, width }: { days: string[]; byDay: Map<string, number>; day: string; setDay: (d: string) => void; hide: boolean; width: number }) {
  const t = useTheme();
  const now = today();
  const max = Math.max(1, ...days.map((d) => byDay.get(d) || 0));
  return (
    <View style={{ width, flexDirection: "row" }}>
      {days.map((d) => {
        const out = byDay.get(d) || 0;
        const on = d === day;
        const isToday = d === now;
        const future = d > now;
        const [y, m, dd] = d.split("-").map(Number);
        const wd = DAYS[new Date(y, m - 1, dd).getDay()][0];
        const dot = out > 0 ? 4 + Math.round((out / max) * 4) : 0;
        return (
          <Press key={d} testID={`week-${d}`} disabled={future} onPress={() => { haptic.tap(); setDay(d); }} accessibilityLabel={`${dayKicker(d)}${hide ? "" : `, spent ${rupees(out)}`}`} scaleTo={0.9}
            style={{ flex: 1, alignItems: "center", gap: 4 }}>
            <T v="caption" style={{ color: on ? t.label : t.label3, fontFamily: font.semibold, fontSize: 11 }}>{wd}</T>
            <DayCircle n={dd} on={on} isToday={isToday} />
            <View style={{ height: 8, justifyContent: "center" }}>
              {dot && !hide ? <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: on ? t.accent : t.label3 }} /> : null}
            </View>
          </Press>
        );
      })}
    </View>
  );
}

function DayCircle({ n, on, isToday }: { n: number; on: boolean; isToday: boolean }) {
  const t = useTheme();
  const v = useSharedValue(on ? 1 : 0);
  useEffect(() => { v.set(withSpring(on ? 1 : 0, { duration: 320, dampingRatio: 0.75 })); }, [on]);
  const fill = useAnimatedStyle(() => ({ opacity: v.get(), transform: [{ scale: 0.6 + v.get() * 0.4 }] }));
  return (
    <View style={{ width: 38, height: 38, alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={[{ position: "absolute", width: 38, height: 38, borderRadius: 19, backgroundColor: isToday ? t.accent : t.label }, fill]} />
      <T style={{ fontFamily: on || isToday ? font.bold : font.medium, fontSize: 17, color: on ? (isToday ? t.accentInk : t.bg) : isToday ? t.accent : t.label }}>{n}</T>
    </View>
  );
}

/** Cash, bank, UPI... as an even 3-column grid; the last cell adds a place. */
function Places({ places: visible, closing }: { places: Account[]; closing: Record<string, number> }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const order = useSettings().placeOrder || [];
  const positions = new Map(order.map((id, index) => [id, index]));
  const places = [...visible].sort((a, b) => (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity));
  const move = async (index: number, dx: number, dy: number) => {
    const col = Math.max(0, Math.min(2, index % 3 + Math.round(dx / (w + gap))));
    const row = Math.max(0, Math.floor(index / 3) + Math.round(dy / (86 + gap)));
    const target = Math.min(places.length - 1, row * 3 + col);
    if (target === index) return;
    // Move inside the full saved order, so places hidden here (shown in Khata) keep their spot.
    const ids = places.map((a) => a.id);
    const full = [...order, ...ids.filter((id) => !order.includes(id))];
    try {
      await saveSettings({ placeOrder: moveId(full, ids[index], ids[target]) });
    } catch {
      toast("Could not save the place order.", { error: true });
    }
  };
  const gap = 10;
  const w = Math.floor((width - space.l * 2 - gap * 2) / 3);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap, marginTop: space.m }}>
      {places.map((a, index) => <MovablePlace key={a.id} account={a} width={w} value={closing[a.id] || 0} onDrop={(dx, dy) => move(index, dx, dy)} />)}
      <Press testID="add-place" onPress={() => router.push("/page-edit")} accessibilityLabel="Add a place" scaleTo={0.96}
        style={{ width: places.length % 3 === 0 ? width - space.l * 2 : w, height: places.length % 3 === 0 ? 48 : 86, borderRadius: radius.l, borderWidth: 1.5, borderStyle: "dashed", borderColor: t.sep, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 }}>
        <Icon name="add" size={18} color={t.label2} />
        <T v="footnote" c="label2">Add place</T>
      </Press>
    </View>
  );
}

/** Hold a place on Today (without moving it): hide it here, leave it out of the total, or edit it. */
function placeMenu(a: Account) {
  haptic.medium();
  const set = (p: Partial<Account>, msg: string) => {
    useVault.getState().put("account", { ...a, ...p } as any)
      .then(() => toast(msg, { action: { label: "Undo", run: () => { void useVault.getState().put("account", a as any); } } }))
      .catch((e) => toast(friendlyError(e, "Could not change the place."), { error: true }));
  };
  openMenu({ title: a.name, sub: "Hold and move to reorder", items: [
    { label: "Hide from Today", icon: "hideEye", testID: "place-hide", onPress: () => set({ hideOnToday: true }, `${a.name} hidden from Today. Find it in Khata.`) },
    a.excludeFromTodayBalance
      ? { label: "Count in the total", icon: "checkCircle", onPress: () => set({ excludeFromTodayBalance: false }, `${a.name} counts in the total again`) }
      : { label: "Leave out of the total", icon: "circle", testID: "place-exclude", onPress: () => set({ excludeFromTodayBalance: true }, `${a.name} left out of In hand`) },
    { label: "Edit place", icon: "edit", onPress: () => router.push({ pathname: "/page-edit", params: { id: a.id } }) },
  ] });
}

function MovablePlace({ account, width, value, onDrop }: { account: Account; width: number; value: number; onDrop(dx: number, dy: number): void }) {
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const dragging = useSharedValue(false);
  const pan = Gesture.Pan().activateAfterLongPress(400)
    .onStart(() => { dragging.set(true); })
    .onUpdate((e) => { x.set(e.translationX); y.set(e.translationY); })
    .onEnd((e) => {
      // Held without moving: the place's options. Moved: drop it in the new spot.
      if (Math.abs(e.translationX) < 12 && Math.abs(e.translationY) < 12) scheduleOnRN(placeMenu, account);
      else scheduleOnRN(onDrop, e.translationX, e.translationY);
    })
    .onFinalize(() => { dragging.set(false); x.set(0); y.set(0); });
  const style = useAnimatedStyle(() => ({
    zIndex: dragging.get() ? 2 : 0,
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: dragging.get() ? 1.04 : 1 }],
  }));
  return (
    <GestureDetector gesture={pan}>
      <Animated.View style={style}><PlaceTile a={account} width={width} value={value} /></Animated.View>
    </GestureDetector>
  );
}

/** What Kozu noticed (offline). One full-width line opens Kozu AI: no sideways row, which fought the tab swipe. */
function ForYou({ txns, day, hide }: { txns: any[]; day: string; hide: boolean }) {
  const t = useTheme();
  const st = useSettings();
  const list = useMemo(() => insights(txns, day, (n) => (hide ? hiddenMoney() : rupees(n)), { plans: st.spendingPlans, rollover: st.budgetRollover }), [txns, day, hide, st.spendingPlans, st.budgetRollover]);
  const [expanded, setExpanded] = useState(true);
  const active = useTabs((state) => state.index === 0);
  useEffect(() => {
    if (!active || !expanded || !list.length) return;
    const timer = setTimeout(() => setExpanded(false), 15000);
    return () => clearTimeout(timer);
  }, [active, expanded, day, list]);
  if (!txns.length || !list.length) return null;
  return (
    <Animated.View entering={FadeInDown.duration(240)} style={{ marginTop: space.m, borderRadius: radius.l, backgroundColor: t.surface, paddingVertical: 14, gap: 10 }}>
      {expanded ? list.map((i, k) => (
        <View key={k} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start", paddingHorizontal: 16 }}>
          <Icon name={i.icon === "tag" ? "tag" : i.icon === "calm" ? "checkCircle" : i.icon === "warn" ? "warn" : "chart"} size={18} color={i.icon === "warn" ? t.orange : t.accent} style={{ marginTop: 2 }} />
          <T v="footnote" c="label" style={{ flex: 1, lineHeight: 20 }}>{i.text}</T>
        </View>
      )) : <Press accessibilityRole="button" onPress={() => setExpanded(true)} style={{ paddingHorizontal: 16, minHeight: 44, justifyContent: "center" }}>
        <T v="callout">Show suggestions</T>
      </Press>}
      <Press testID="foryou-ask" onPress={() => { haptic.tap(); router.push("/ask"); }} scaleTo={0.98}
        style={{ flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 10, paddingHorizontal: 6, minHeight: 44, borderTopWidth: 0.5, borderColor: t.sep }}>
        <Icon name="ask" size={18} color={t.accent} />
        <T v="footnote" c="accent" style={{ flex: 1, fontFamily: font.semibold }}>Ask Kozu AI about this</T>
        <Icon name="right" size={16} color={t.label3} />
      </Press>
    </Animated.View>
  );
}
