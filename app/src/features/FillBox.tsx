// "Write or speak, and the form fills itself." One line at the top of a new form. The words are read on the phone, and by
// Kozu AI when something needed is missing. The form stays open for checking: only its own Save button saves.
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { TextInput, View } from "react-native";
import { guessForm, readForm, type Form, type FormKind } from "../lib/fill";
import { fillForm, useFill } from "../lib/fillai";
import { aiConfig, useAccounts, useSettings } from "../lib/hooks";
import { today, type Account } from "../lib/money";

import { away } from "../lib/vault";
import { Icon } from "../ui/Icon";
import { Spinner } from "../ui/glassy";
import { Press, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { font, radius, space, useTheme } from "../ui/theme";

/** Open a filled form on its own screen. */
export function openForm(form: Form, text: string) {
  useFill.getState().set(form, text);
  if (form.kind === "ipo") router.push("/ipo-edit");
  else if (form.kind === "holding") router.push("/holding");
  else if (form.kind === "goal") router.push("/goals");
  else if (form.kind === "page") router.push("/page-edit");
  else router.push({ pathname: "/note/[id]", params: { id: "new" } });
}
/** Words that are clearly for a form open it filled; true when they did. */
export function formFromWords(text: string, accounts: Account[]) {
  const g = guessForm(text);
  if (!g?.sure) return false;
  openForm(readForm(g.kind, text, today(), accounts), text);
  return true;
}

type Props = {
  placeholder: string;
  /** A form filled by the phone's reader or Kozu AI. */
  onFill?: (form: any) => void;
  kind?: FormKind;
  /** For forms with a reader of their own (an entry): gets the words, answers true when it filled something. */
  read?: (text: string) => Promise<boolean>;
};
export function FillBox({ kind, placeholder, onFill, read }: Props) {
  const t = useTheme();
  const settings = useSettings();
  const accounts = useAccounts();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [hearing, setHearing] = useState(false);
  const mine = useRef(false); // the microphone is shared with other screens: only listen to our own
  const heard = useRef("");
  const stop = useRef<AbortController | null>(null);

  const go = async (words: string) => {
    const s = words.trim();
    if (!s || busy) return;
    setBusy(true);
    stop.current = new AbortController();
    try {
      let ok: boolean;
      let failed = false;
      if (read) ok = await read(s);
      else {
        const r = await fillForm(aiConfig(settings), kind!, s, accounts, stop.current.signal);
        if (stop.current.signal.aborted) return;
        ok = Object.keys(r.form).length > 1;
        failed = !!r.failed;
        if (ok) onFill!(r.form);
      }
      if (ok) { haptic.success(); if (failed) toast("Kozu AI not reached. Check what is missing."); }
      else toast(failed ? "Kozu AI not reached. Fill it below." : "Not understood. Fill it below.", { error: true });
    } finally { setBusy(false); }
  };
  // Opened from Today, voice or the chat: the form is already filled, and its words show here.
  useEffect(() => {
    const got = kind && useFill.getState().take(kind);
    if (got) { setText(got.text); onFill?.(got.form); if (got.text && aiConfig(settings)) void go(got.text); }
    return () => { stop.current?.abort(); if (mine.current) ExpoSpeechRecognitionModule.abort(); };
  }, []);

  useSpeechRecognitionEvent("result", (e) => { if (mine.current) { heard.current = e.results[0]?.transcript || ""; setText(heard.current); } });
  useSpeechRecognitionEvent("end", () => { if (!mine.current) return; mine.current = false; setHearing(false); void go(heard.current); });
  useSpeechRecognitionEvent("error", () => { if (mine.current) { mine.current = false; setHearing(false); } });
  const listen = async () => {
    if (hearing) return ExpoSpeechRecognitionModule.stop();
    const p = await away(() => ExpoSpeechRecognitionModule.requestPermissionsAsync());
    if (!p.granted) return toast("Microphone is off for Kozu.", { error: true });
    haptic.medium();
    heard.current = "";
    mine.current = true;
    setHearing(true);
    ExpoSpeechRecognitionModule.start({ lang: settings.voiceLang || "en-IN", interimResults: true, addsPunctuation: true });
  };
  const has = !!text.trim();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, paddingLeft: 14, paddingRight: 4, marginBottom: space.l, borderRadius: radius.pill, backgroundColor: t.accentSoft }}>
      <Icon name="ask" size={18} color={t.accent} />
      <TextInput testID="fill-text" value={text} onChangeText={setText} placeholder={hearing ? "Listening" : placeholder} placeholderTextColor={t.label2} selectionColor={t.accent} returnKeyType="done"
        onSubmitEditing={() => go(text)} editable={!busy} accessibilityLabel="Write or speak to fill this form" style={{ flex: 1, minHeight: 44, paddingVertical: 10, color: t.label, fontFamily: font.regular, fontSize: 15 }} />
      <Press testID="fill-go" onPress={() => (has && !hearing ? go(text) : listen())} disabled={busy} scaleTo={0.92} accessibilityRole="button" accessibilityLabel={hearing ? "Stop" : has ? "Fill the form" : "Speak"}
        style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: has || hearing ? t.accent : "transparent" }}>
        {busy ? <Spinner size={22} color={has ? t.accentInk : t.accent} label="Reading" /> : <Icon name={has && !hearing ? "check" : "mic"} size={20} color={has || hearing ? t.accentInk : t.accent} />}
      </Press>
    </View>
  );
}
