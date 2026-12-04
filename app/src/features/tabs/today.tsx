// Today: the money diary. What you hold and whose it is, today's page of entries, the places that
// changed, and a box to write or speak the day in your own words.
import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, TextInput, View, AppState, type TextInputInstance } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { aiConfig, saveProposals, saveSettings, useBalances, useDiary, usePending, useRecurring, useSettings } from "../../lib/hooks";
import { describe, dueRecurring } from "../../lib/recurring";
import { useVault } from "../../lib/vault";
import { Button } from "../../ui/kit";
import { addDays, dayPage, isLiquid, today, totals } from "../../lib/money";
import { parseDiary } from "../../lib/parse";
import { parseDiaryAi } from "../../lib/ai";
import { useDraft } from "../../lib/draft";
import { checkSms } from "../../lib/capture";
import { Icon } from "../../ui/Icon";
import { Amount, Card, IconButton, Press, Section, T, haptic, usePrivacy, Empty } from "../../ui/kit";
import { EntryRow, PlaceTile, WhoseBar } from "../../ui/money";
import { Fab, Screen } from "../../ui/Screen";
import { toast } from "../../ui/toast";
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
  const tot = useMemo(() => totals(accounts, page.closing), [accounts, page]);
  const places = accounts.filter((a) => !a.archived && isLiquid(a));
  const [refreshing, setRefreshing] = useState(false);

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
    <Screen
      testID="today"
      title={dayTitle(day)}
      kicker={dayKicker(day)}
      refreshing={refreshing}
      onRefresh={async () => { setRefreshing(true); await refreshSms(); setRefreshing(false); }}
      right={
        <>
          <IconButton testID="privacy" icon={hide ? "eyeOff" : "eye"} label={hide ? "Show amounts" : "Hide amounts"} onPress={() => { haptic.tap(); togglePrivacy(); }} />
          <IconButton testID="ask" icon="ask" label="Ask Kosh" tint={t.accent} onPress={() => router.push("/ask")} />
          <IconButton testID="settings" icon="settings" label="Settings" onPress={() => router.push("/settings")} />
        </>
      }
      fab={<Fab testID="fab" label="Add" onPress={() => router.push("/capture")} onLongPress={() => router.push({ pathname: "/capture", params: { voice: "1" } })} />}
    >
      {/* Day switcher */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: -8, marginBottom: space.l, paddingHorizontal: space.xs }}>
        <IconButton icon="left" label="Previous day" size={34} onPress={() => { haptic.tap(); setDay(addDays(day, -1)); }} />
        <IconButton icon="right" label="Next day" size={34} onPress={() => { if (day < today()) { haptic.tap(); setDay(addDays(day, 1)); } }} tint={day < today() ? t.label : t.label3} />
        {day !== today() ? (
          <Press onPress={() => setDay(today())} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: t.accentSoft, justifyContent: "center" }}>
            <T v="label" c="accent">Back to today</T>
          </Press>
        ) : null}
      </View>

      {/* What I hold */}
      <Card testID="inhand">
        <T v="footnote" c="label2">{day === today() ? "In hand now" : "In hand that night"}</T>
        <Amount testID="inhand-amount" value={tot.inHand} v="hero" style={{ marginTop: 2 }} />
        <WhoseBar accounts={accounts} bal={page.closing} />
        <View style={{ flexDirection: "row", marginTop: space.l, gap: space.l }}>
          <Stat label="In" value={page.income} c="green" />
          <Stat label="Out" value={page.expense} c="label" />
          <Stat label="Moved" value={page.moved} c="label2" />
        </View>
      </Card>

      {/* Places */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l, marginTop: space.m }} contentContainerStyle={{ paddingHorizontal: space.l, gap: 10 }}>
        {places.map((a) => <PlaceTile key={a.id} a={a} value={page.closing[a.id] || 0} />)}
        <Press onPress={() => router.push("/page-edit")} style={{ width: 64, borderRadius: radius.l, backgroundColor: t.fill, alignItems: "center", justifyContent: "center" }}>
          <Icon name="add" size={24} color={t.label2} />
        </Press>
      </ScrollView>

      {/* Bank messages waiting */}
      {pending.length ? (
        <Press testID="inbox-banner" onPress={() => router.push("/inbox")} style={{ marginTop: space.m, flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: radius.l, backgroundColor: t.accentSoft }}>
          <Icon name="sms" size={22} color={t.accent} />
          <T v="callout" style={{ flex: 1 }}>{pending.length} from bank messages</T>
          <T v="label" c="accent">Review</T>
        </Press>
      ) : null}

      {/* Repeating entries that are due (rent, EMI, SIP...) */}
      {day === today() ? <DueList accounts={accounts} /> : null}

      {/* Write the day */}
      <Composer day={day} />

      {/* The day's page */}
      <Section title="Entries" action={page.entries.length ? "Count cash" : undefined} onAction={() => router.push("/count")}>
        {page.entries.length ? (
          <Card pad={false}>
            {page.entries.map((e, i) => <EntryRow testID={`entry-${i}`} key={e.id} t={e} accounts={accounts} last={i === page.entries.length - 1} />)}
          </Card>
        ) : (
          <Card>
            <Empty icon="today" title="Nothing on this page yet" sub="Write or speak what happened. Try: 450 petrol cash, 5000 SBI me jama kiya" />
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
                <Amount value={c.open} v="footnote" c="label2" />
                <Icon name="right" size={14} color={t.label3} style={{ marginHorizontal: 6 }} />
                <Amount value={c.close} v="callout" style={{ fontFamily: font.semibold, minWidth: 90, textAlign: "right" }} />
              </View>
            ))}
          </Card>
        </Section>
      ) : null}

      {/* Words of the day */}
      {diary?.text ? (
        <Section title="Diary">
          <Card>
            <T v="callout" style={{ lineHeight: 25 }}>{diary.text}</T>
          </Card>
        </Section>
      ) : null}
    </Screen>
  );
}

function Stat({ label, value, c }: { label: string; value: number; c: "green" | "label" | "label2" }) {
  return (
    <View style={{ flex: 1 }}>
      <T v="caption" c="label2">{label}</T>
      <Amount value={value} v="headline" c={c} short />
    </View>
  );
}

function Composer({ day }: { day: string }) {
  const t = useTheme();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<TextInputInstance>(null);
  const { accounts } = useBalances();
  const settings = useSettings();
  const send = async () => {
    const s = text.trim();
    if (!s) return;
    setBusy(true);
    try {
      let r = parseDiary(s, accounts, day);
      const ai = aiConfig(settings);
      if (ai && (r.unsure.length || (!r.entries.length && /\d/.test(s)))) {
        try {
          const aiEntries = await parseDiaryAi(ai, s, accounts, day);
          if (aiEntries.length) r = { ...r, entries: aiEntries, unsure: [] };
        } catch (e: any) {
          toast(`AI not reached: ${e.message}. Using the quick reader.`, { error: true });
        }
      }
      useDraft.getState().set({ proposals: r.entries, words: r.words, text: s, source: "diary", photo: undefined, pendingIds: [] });
      setText("");
      input.current?.blur();
      router.push("/review");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Animated.View entering={FadeIn} style={{ marginTop: space.m, backgroundColor: t.surface, borderRadius: radius.l, padding: 6, paddingLeft: 16, flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
      <TextInput
        testID="composer"
        ref={input}
        value={text}
        onChangeText={setText}
        placeholder="Write your day…"
        placeholderTextColor={t.label3}
        selectionColor={t.accent}
        multiline
        style={{ flex: 1, color: t.label, fontFamily: font.regular, fontSize: 17, lineHeight: 23, paddingVertical: 12, maxHeight: 160 }}
      />
      {text.trim() ? (
        <IconButton testID="composer-send" icon="send" label="Add to diary" bg={t.accent} tint={t.accentInk} size={44} onPress={send} />
      ) : (
        <IconButton testID="composer-mic" icon="mic" label="Speak" bg={t.accentSoft} tint={t.accent} size={44} onPress={() => router.push({ pathname: "/capture", params: { voice: "1" } })} />
      )}
      {busy ? <View style={{ position: "absolute", inset: 0, borderRadius: radius.l, backgroundColor: t.surface + "CC", alignItems: "center", justifyContent: "center" }}><T v="sub" c="label2">Reading…</T></View> : null}
    </Animated.View>
  );
}

function DueList({ accounts }: { accounts: any[] }) {
  const t = useTheme();
  const list = useRecurring();
  const due = useMemo(() => dueRecurring(list, today()), [list]);
  if (!due.length) return null;
  const book = async (i: number, skip: boolean) => {
    const { r, date } = due[i];
    if (!skip) await saveProposals([{ kind: r.kind, amount: r.amount, from: r.from, to: r.to, category: r.category, note: r.note, date, confidence: "high", text: "" }], "manual");
    await useVault.getState().put("recurring", { ...r, last: date } as any);
    haptic.success();
    toast(skip ? "Skipped" : "Added");
  };
  return (
    <Section title="Due">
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
    </Section>
  );
}
