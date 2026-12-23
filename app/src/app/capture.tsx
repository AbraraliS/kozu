// Add anything. Speak your day, or "Scan anything": Kozu works out what the camera saw (a card or ID,
// a payment screenshot, a bill, a UPI QR or a plain page) and goes to the right place. Pick many payment
// screenshots at once to book them together. Everything is read on the phone; AI only helps when the
// offline readers find no amount.
import { friendlyError } from "../lib/errors";
import { away } from "../lib/vault";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { cancelAnimation, Easing, FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from "react-native-reanimated";
import { aiConfig, saveSettings, useAccounts, useSettings } from "../lib/hooks";
import { type Proposal } from "../lib/parse";
import { readImageAi } from "../lib/ai";
import { readWords } from "../lib/read";
import { guessForm, readForm } from "../lib/fill";
import { openForm } from "../features/FillBox";
import { useDraft } from "../lib/draft";
import { jpegBase64, pickImage, pickImages, readQr, readText, scanDocuments } from "../lib/capture";
import { readBill, readPaymentScreenshot, readUpiQr, whatIs, type Money } from "../lib/scan";
import { savePhoto, useVault } from "../lib/vault";
import { today, nowTime, categoriesFor, type Account } from "../lib/money";
import { cardFromUris, useCardDraft } from "./card-new";
import { Icon, IconName } from "../ui/Icon";
import { Button, Field, Chip, Press, T, haptic } from "../ui/kit";
import { Logo } from "../ui/Logo";
import { toast } from "../ui/toast";
import { radius, space, useTheme } from "../ui/theme";

const LANGS: [string, string][] = [["en-IN", "English"], ["hi-IN", "हिंदी"], ["gu-IN", "ગુજરાતી"]];

/** Turn what a bill or screenshot said into one entry for the review screen. */
function toProposal(m: Money, kind: "bill" | "shot", accounts: Account[], day: string, text: string): Proposal {
  const cash = accounts.find((a) => a.kind === "cash")?.id;
  const upi = accounts.find((a) => a.kind === "wallet")?.id || cash;
  const from = kind === "shot" ? upi : cash;
  const person = accounts.find((a) => (a.kind === "person" || a.kind === "business") && m.party && a.name.toLowerCase() === m.party.toLowerCase());
  const cat = categoriesFor("expense").find(([n, , , kw]) => n === m.category || kw.some((w) => `${m.merchant || m.party || ""}`.toLowerCase().includes(w)))?.[0] || "Other";
  const date = m.date && m.date <= today() ? m.date : day;
  const base = { amount: m.amount!, date, time: m.time || (date === today() ? nowTime() : undefined), note: m.party || m.merchant || (kind === "bill" ? "Bill" : "Payment"), confidence: "high" as const, text };
  return person
    ? m.direction === "in" ? { ...base, kind: "transfer", from: person.id, to: from } : { ...base, kind: "transfer", from, to: person.id }
    : m.direction === "in" ? { ...base, kind: "income", to: from, category: "Other" } : { ...base, kind: "expense", from, category: cat };
}

export default function Capture() {
  const t = useTheme();
  const params = useLocalSearchParams<{ voice?: string; write?: string; scan?: string }>();
  const accounts = useAccounts();
  const settings = useSettings();
  const [listening, setListening] = useState(false);
  const [writing, setWriting] = useState(!!params.write);
  const [diary, setDiary] = useState("");
  const [heard, setHeard] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const finalText = useRef("");
  const lang = settings.voiceLang || "en-IN";
  const day = useDraft((s) => s.day);
  const ai = aiConfig(settings);
  const insets = useSafeAreaInsets();

  useSpeechRecognitionEvent("result", (e) => {
    const s = e.results[0]?.transcript || "";
    setHeard(s);
    if (e.isFinal) finalText.current = (finalText.current + " " + s).trim();
  });
  useSpeechRecognitionEvent("end", () => {
    setListening(false);
    const s = (finalText.current || heard).trim();
    if (s) finish(s);
  });
  useSpeechRecognitionEvent("error", (e) => {
    setListening(false);
    if (e.error !== "no-speech" && e.error !== "aborted") toast(`Voice: ${e.message}`, { error: true });
  });

  const listen = async () => {
    const p = await away(() => ExpoSpeechRecognitionModule.requestPermissionsAsync());
    if (!p.granted) return toast("Microphone is off for Kozu. Turn it on in Android settings.", { error: true });
    finalText.current = "";
    setHeard("");
    setListening(true);
    haptic.medium();
    ExpoSpeechRecognitionModule.start({ lang, interimResults: true, continuous: true, addsPunctuation: true, androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 2500 } as any });
  };
  const stop = () => {
    haptic.light();
    ExpoSpeechRecognitionModule.stop();
  };

  useEffect(() => {
    if (params.voice) listen();
    if (params.scan) scanAnything();
    return () => ExpoSpeechRecognitionModule.abort();
  }, []);

  const reading = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const finish = async (text: string, source: "diary" | "voice" = "voice") => {
    if (reading.current || !mounted.current) return;
    // "Applied for an IPO...", "remind me to...": its own form, filled, takes this screen's place.
    const g = guessForm(text);
    if (g?.sure) { router.back(); openForm(readForm(g.kind, text, today(), accounts), text); return; }
    reading.current = true;
    try {
      setBusy(source === "diary" ? "Reading your entry" : "Reading what you said");
      const r = await readWords(text, accounts, day, settings);
      if (!mounted.current) return;
      useDraft.getState().set({ aiAlt: undefined, aiNote: undefined, proposals: r.entries, words: r.words, text, source, photo: undefined, pendingIds: [], refining: !!(r as any).refining });
      router.replace("/review");
    } catch {
      if (mounted.current) toast("Could not read the entry. Try again.", { error: true });
    } finally {
      reading.current = false;
      if (mounted.current) setBusy(null);
    }
  };

  /** One bill or payment screenshot: offline readers first, then your AI if no amount was found. */
  const readMoney = async (uri: string, kind: "bill" | "shot", known?: string) => {
    const [text, photo] = await Promise.all([known ?? readText(uri), jpegBase64(uri, 1200, 0.75)]);
    let m = readPaymentScreenshot(text) || (kind === "bill" ? readBill(text) : null);
    if ((!m || !m.amount) && ai) {
      setBusy("Asking Kozu AI");
      try {
        // A small copy for the AI (about 80 KB): uploads in a moment and reads just as well.
        const a = await readImageAi(ai, await jpegBase64(uri, 832, 0.6), text);
        if (a?.amount) m = { amount: a.amount, direction: a.direction, party: a.party, date: a.date, category: a.category };
      } catch {}
    }
    return { m, text, photo };
  };

  const run = async (label: string, job: () => Promise<void>) => {
    setBusy(label);
    try { await job(); } catch (e: any) { setBusy(null); toast(friendlyError(e, "Something went wrong"), { error: true }); }
  };

  const toReview = (proposals: Proposal[], photo?: string) => {
    haptic.success();
    useDraft.getState().set({ aiAlt: undefined, aiNote: undefined, refining: false, proposals, words: [], text: "", source: "scan", photo, pendingIds: [] });
    setBusy(null);
    router.replace("/review");
  };

  const scanAnything = () => run("Looking at it", async () => {
    const uris = await scanDocuments(4).catch(() => [] as string[]);
    if (!uris.length) return setBusy(null);
    const texts = await Promise.all(uris.map(readText));
    const codes = ((await Promise.all(uris.map(readQr))).filter(Boolean) as { value: string }[]).map((c) => c.value);
    const kind = whatIs(texts.join("\n"), codes);
    if (kind === "card") {
      setBusy("Filling in the card");
      useCardDraft.getState().set(await cardFromUris(uris, { texts }));
      haptic.success();
      return router.replace("/card-edit");
    }
    if (kind === "payment" || kind === "bill") {
      setBusy(kind === "bill" ? "Reading the bill" : "Reading the payment");
      const { m, text, photo } = await readMoney(uris[0], kind === "bill" ? "bill" : "shot", texts[0]);
      if (!m?.amount) { setBusy(null); return toast("No amount found. Add it by hand.", { error: true }); }
      return toReview([toProposal(m, kind === "bill" ? "bill" : "shot", accounts, day, text)], photo);
    }
    if (kind === "upi") {
      const u = codes.map(readUpiQr).find(Boolean)!;
      setBusy(null);
      toast(u.name ? `${u.name} · ${u.vpa}` : u.vpa);
      return router.replace({ pathname: "/entry", params: { kind: "expense", note: u.name || u.vpa, ...(u.amount ? { amount: String(u.amount) } : {}) } });
    }
    // A plain page: keep it as a note, photo and text together.
    setBusy("Making a note");
    const blocks: { k: "p" | "t"; text: string }[] = [];
    for (let i = 0; i < uris.length; i++) {
      blocks.push({ k: "p", text: await savePhoto(await jpegBase64(uris[i], 1600)) });
      if (texts[i].trim()) blocks.push({ k: "t", text: texts[i].trim() });
    }
    const first = texts.join("\n").split("\n").find((l) => l.trim().length > 2)?.trim().slice(0, 60) || "Scanned page";
    const rec = await useVault.getState().put("note", { title: first, blocks, labels: ["scan"] } as any);
    haptic.success();
    router.replace({ pathname: "/note/[id]", params: { id: rec.id } });
  });

  const manyShots = () => run("Reading screenshots", async () => {
    const uris = await pickImages(20);
    if (!uris.length) return setBusy(null);
    const out: Proposal[] = [];
    let missed = 0;
    for (let i = 0; i < uris.length; i++) {
      setBusy(`Reading ${i + 1} of ${uris.length}`);
      const { m, text } = await readMoney(uris[i], "shot");
      if (m?.amount) out.push(toProposal(m, "shot", accounts, day, text)); else missed++;
    }
    if (missed) toast(`${missed} had no amount`, { error: !out.length });
    if (!out.length) return setBusy(null);
    toReview(out);
  });

  const oneShot = () => run("Reading it", async () => {
    const u = await pickImage();
    if (!u) return setBusy(null);
    const { m, text, photo } = await readMoney(u, "shot");
    if (!m?.amount) { setBusy(null); return toast("No amount found. Add it by hand.", { error: true }); }
    toReview([toProposal(m, "shot", accounts, day, text)], photo);
  });

  if (busy) {
    return (
      <Animated.View entering={FadeIn.duration(160)} style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 18, minHeight: 360 }}>
        <Logo size={84} loading />
        <T v="headline" c="label2">{busy}</T>
      </Animated.View>
    );
  }

  if (writing) {
    return (
      <View style={{ padding: space.l, paddingBottom: insets.bottom + space.l }}>
        <Field testID="capture-diary" label="Write a diary entry" value={diary} onChangeText={setDiary} multiline autoFocus style={{ maxHeight: 140 }} />
        <View style={{ flexDirection: "row", gap: space.s, marginTop: space.s }}>
          <Button title="Back" kind="secondary" style={{ flex: 1 }} disabled={!!busy} onPress={() => (params.write ? router.back() : setWriting(false))} />
          <Button testID="capture-diary-review" title="Review entry" style={{ flex: 2 }} loading={!!busy} disabled={!diary.trim() || !!busy} onPress={() => finish(diary.trim(), "diary")} />
        </View>
      </View>
    );
  }

  return (
    <View style={{ padding: space.l, paddingTop: 28, paddingBottom: insets.bottom + space.l }}>
      <View style={{ alignItems: "center", gap: 14 }}>
        <Press testID="mic" onPress={listening ? stop : listen} scaleTo={0.94} accessibilityLabel={listening ? "Stop" : "Speak"}>
          <Pulse on={listening} />
        </Press>
        <T v="headline" center>{listening ? "Listening… tap to finish" : "Tap and say your day"}</T>
        <T v="sub" c="label2" center lines={3} style={{ minHeight: 40, paddingHorizontal: 12 }}>{heard || "“Petrol 500 cash, Rahul ne 2000 wapas diye”"}</T>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {LANGS.map(([code, label]) => <Chip key={code} label={label} active={lang === code} onPress={() => saveSettings({ voiceLang: code })} />)}
        </View>
      </View>

      <Button testID="write-diary" title="Write a diary entry" icon="notes" kind="secondary" style={{ marginTop: space.l }} disabled={listening} onPress={() => setWriting(true)} />
      <Animated.View entering={FadeInDown.duration(220).delay(40)}>
        <Press testID="scan-any" onPress={scanAnything} scaleTo={0.98}
          style={{ marginTop: space.xxl, borderRadius: radius.xl, backgroundColor: t.accent, padding: 18, flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: "rgba(0,0,0,0.12)", alignItems: "center", justifyContent: "center" }}>
            <Icon name="scan" size={28} color={t.accentInk} />
          </View>
          <View style={{ flex: 1 }}>
            <T v="headline" style={{ color: t.accentInk }}>Scan anything</T>
            <T v="footnote" style={{ color: t.accentInk, opacity: 0.75 }}>Bill, card, ID, QR or a page</T>
          </View>
          <Icon name="right" size={18} color={t.accentInk} />
        </Press>
      </Animated.View>
      <Animated.View entering={FadeInDown.duration(220).delay(90)} style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
        <Tile testID="scan-shot" icon="photo" label="Screenshot" onPress={oneShot} />
        <Tile testID="scan-many" icon="copy" label="Many at once" onPress={manyShots} />
        <Tile testID="scan-card" icon="card" label="Card / ID" onPress={() => router.replace("/card-new")} />
      </Animated.View>
      <Animated.View entering={FadeInDown.duration(220).delay(140)} style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
        <Tile testID="quick-out" icon="out" label="Spent" small onPress={() => router.replace({ pathname: "/entry", params: { kind: "expense" } })} />
        <Tile testID="quick-in" icon="in" label="Got" small onPress={() => router.replace({ pathname: "/entry", params: { kind: "income" } })} />
        <Tile testID="quick-move" icon="move" label="Moved" small onPress={() => router.replace({ pathname: "/entry", params: { kind: "transfer" } })} />
      </Animated.View>
    </View>
  );
}

function Tile({ icon, label, onPress, small, testID }: { icon: IconName; label: string; onPress: () => void; small?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={() => { haptic.tap(); onPress(); }} style={{ flex: 1, height: small ? 56 : 88, borderRadius: radius.l, backgroundColor: t.bg, alignItems: "center", justifyContent: "center", gap: small ? 0 : 8, flexDirection: small ? "row" : "column" }}>
      <Icon name={icon} size={small ? 20 : 24} color={t.accent} style={small ? { marginRight: 8 } : undefined} />
      <T v={small ? "label" : "footnote"}>{label}</T>
    </Press>
  );
}

function Pulse({ on }: { on: boolean }) {
  const t = useTheme();
  const s = useSharedValue(1);
  useEffect(() => {
    if (on) s.set(withRepeat(withTiming(1.18, { duration: 900, easing: Easing.bezier(0.77, 0, 0.175, 1) }), -1, true));
    else {
      cancelAnimation(s);
      s.set(withTiming(1, { duration: 200 }));
    }
  }, [on]);
  const ring = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }], opacity: 2 - s.get() * 1.3 }));
  return (
    <View style={{ width: 120, height: 120, alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={[{ position: "absolute", width: 120, height: 120, borderRadius: 60, backgroundColor: t.accentSoft }, ring]} />
      <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: on ? t.accent : t.accentSoft, alignItems: "center", justifyContent: "center" }}>
        <Icon name={on ? "stop" : "mic"} size={38} color={on ? t.accentInk : t.accent} />
      </View>
    </View>
  );
}
