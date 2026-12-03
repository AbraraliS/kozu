// Add anything: speak (hold the mic), scan a bill or a payment screenshot, or pick a quick entry.
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming, cancelAnimation, Easing } from "react-native-reanimated";
import { aiConfig, saveSettings, useAccounts, useSettings } from "../lib/hooks";
import { parseDiary, type Proposal } from "../lib/parse";
import { parseDiaryAi, readImageAi } from "../lib/ai";
import { useDraft } from "../lib/draft";
import { jpegBase64, pickImage, readText, scanDocuments } from "../lib/capture";
import { readBill, readPaymentScreenshot } from "../lib/scan";
import { today, nowTime, EXPENSE_CATEGORIES } from "../lib/money";
import { Icon, IconName } from "../ui/Icon";
import { Chip, Press, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { radius, space, useTheme } from "../ui/theme";

const LANGS: [string, string][] = [["en-IN", "English"], ["hi-IN", "हिंदी"], ["gu-IN", "ગુજરાતી"]];

export default function Capture() {
  const t = useTheme();
  const params = useLocalSearchParams<{ voice?: string }>();
  const accounts = useAccounts();
  const settings = useSettings();
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const finalText = useRef("");
  const lang = settings.voiceLang || "en-IN";
  const day = useDraft((s) => s.day);

  useSpeechRecognitionEvent("result", (e) => {
    const s = e.results[0]?.transcript || "";
    setHeard(s);
    if (e.isFinal) finalText.current = (finalText.current + " " + s).trim();
  });
  useSpeechRecognitionEvent("end", () => {
    setListening(false);
    const s = (finalText.current || heard).trim();
    if (s) finish(s, "voice");
  });
  useSpeechRecognitionEvent("error", (e) => {
    setListening(false);
    if (e.error !== "no-speech" && e.error !== "aborted") toast(`Voice: ${e.message}`, { error: true });
  });

  const listen = async () => {
    const p = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!p.granted) return toast("Microphone is off for Kosh. Turn it on in Android settings.", { error: true });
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
    return () => ExpoSpeechRecognitionModule.abort();
  }, []);

  const finish = async (text: string, source: "voice" | "diary") => {
    setBusy("Reading what you said…");
    let r = parseDiary(text, accounts, day);
    const ai = aiConfig(settings);
    if (ai && (r.unsure.length || !r.entries.length)) {
      try {
        const e = await parseDiaryAi(ai, text, accounts, day);
        if (e.length) r = { ...r, entries: e, unsure: [] };
      } catch {}
    }
    useDraft.getState().set({ proposals: r.entries, words: r.words, text, source, photo: undefined, pendingIds: [] });
    setBusy(null);
    router.replace("/review");
  };

  const fromImage = async (uri: string, kind: "bill" | "shot") => {
    setBusy("Reading it…");
    try {
      const [text, photo] = await Promise.all([readText(uri), jpegBase64(uri, 1200, 0.75)]);
      let m = readPaymentScreenshot(text) || (kind === "bill" ? readBill(text) : null);
      const ai = aiConfig(settings);
      if ((!m || !m.amount) && ai) {
        setBusy("Asking your AI…");
        try {
          const a = await readImageAi(ai, photo);
          if (a?.amount) m = { amount: a.amount, direction: a.direction, party: a.party, date: a.date, category: a.category };
        } catch {}
      }
      if (!m?.amount) {
        setBusy(null);
        return toast("Couldn't find an amount. Add it by hand.", { error: true });
      }
      const cash = accounts.find((a) => a.kind === "cash")?.id;
      const upi = accounts.find((a) => a.kind === "wallet")?.id || cash;
      const from = kind === "shot" ? upi : cash;
      const person = accounts.find((a) => (a.kind === "person" || a.kind === "business") && m!.party && a.name.toLowerCase() === m!.party.toLowerCase());
      const cat = EXPENSE_CATEGORIES.find(([n, , , kw]) => n === m!.category || kw.some((w) => `${m!.merchant || m!.party || ""}`.toLowerCase().includes(w)))?.[0] || "Other";
      const date = m.date && m.date <= today() ? m.date : day;
      const base = { amount: m.amount, date, time: m.time || (date === today() ? nowTime() : undefined), note: m.party || m.merchant || (kind === "bill" ? "Bill" : "Payment"), confidence: "high" as const, text };
      const p: Proposal = person
        ? m.direction === "in" ? { ...base, kind: "transfer", from: person.id, to: from } : { ...base, kind: "transfer", from, to: person.id }
        : m.direction === "in" ? { ...base, kind: "income", to: from, category: "Other" } : { ...base, kind: "expense", from, category: cat };
      useDraft.getState().set({ proposals: [p], words: [], text: "", source: "scan", photo, pendingIds: [] });
      setBusy(null);
      router.replace("/review");
    } catch (e: any) {
      setBusy(null);
      toast(e.message, { error: true });
    }
  };

  return (
    <View style={{ flex: 1, padding: space.l, paddingTop: 28 }}>
      {busy ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12 }}>
          <Pulse on />
          <T v="headline">{busy}</T>
        </View>
      ) : (
        <>
          <View style={{ alignItems: "center", gap: 14 }}>
            <Press testID="mic" onPress={listening ? stop : listen} scaleTo={0.94} accessibilityLabel={listening ? "Stop" : "Speak"}>
              <Pulse on={listening} />
            </Press>
            <T v="headline" center>{listening ? "Listening… tap to finish" : "Tap and say your day"}</T>
            <T v="sub" c="label2" center lines={3} style={{ minHeight: 40, paddingHorizontal: 12 }}>{heard || "“Petrol 500 cash, Rahul ne 2000 wapas diye, 5000 bank me jama”"}</T>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {LANGS.map(([code, label]) => <Chip key={code} label={label} active={lang === code} onPress={() => saveSettings({ voiceLang: code })} />)}
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: 10, marginTop: space.xxl }}>
            <Tile testID="scan-bill" icon="scan" label="Bill" onPress={async () => { const [u] = await scanDocuments(1).catch(() => []); if (u) fromImage(u, "bill"); }} />
            <Tile testID="scan-shot" icon="photo" label="Screenshot" onPress={async () => { const u = await pickImage(); if (u) fromImage(u, "shot"); }} />
            <Tile testID="scan-card" icon="card" label="Card / ID" onPress={() => router.replace("/card-new")} />
          </View>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
            <Tile testID="quick-out" icon="out" label="Spent" small onPress={() => router.replace({ pathname: "/entry", params: { kind: "expense" } })} />
            <Tile testID="quick-in" icon="in" label="Got" small onPress={() => router.replace({ pathname: "/entry", params: { kind: "income" } })} />
            <Tile testID="quick-move" icon="move" label="Moved" small onPress={() => router.replace({ pathname: "/entry", params: { kind: "transfer" } })} />
          </View>
        </>
      )}
    </View>
  );
}

function Tile({ icon, label, onPress, small, testID }: { icon: IconName; label: string; onPress: () => void; small?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={() => { haptic.tap(); onPress(); }} style={{ flex: 1, height: small ? 56 : 92, borderRadius: radius.l, backgroundColor: t.bg, alignItems: "center", justifyContent: "center", gap: small ? 0 : 8, flexDirection: small ? "row" : "column" }}>
      <Icon name={icon} size={small ? 20 : 26} color={t.accent} style={small ? { marginRight: 8 } : undefined} />
      <T v={small ? "label" : "sub"}>{label}</T>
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
