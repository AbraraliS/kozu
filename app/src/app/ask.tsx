// Ask Kosh: streaming chat with your own AI server about your money and notes.
// Card and ID numbers never go into the prompt (lib/context.ts).
import { router } from "expo-router";
import { useRef, useState } from "react";
import { FlatList, TextInput, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ASK_SYSTEM, chat } from "../lib/ai";
import { buildContext } from "../lib/context";
import { aiConfig, useBalances, useCards, useNotes, useSettings } from "../lib/hooks";
import { Button, Card, IconButton, T, haptic } from "../ui/kit";
import { font, radius, space, useTheme } from "../ui/theme";

type Msg = { role: "user" | "assistant"; content: string };
const STARTERS = ["How much cash do I have, and whose is it?", "Who owes me money?", "Where did most money go this month?", "Summarise this week"];

export default function Ask() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const settings = useSettings();
  const { accounts, txns } = useBalances();
  const notes = useNotes();
  const cards = useCards();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const ai = aiConfig(settings);

  const send = async (q: string) => {
    if (!q.trim() || !ai || busy) return;
    haptic.tap();
    const next: Msg[] = [...msgs, { role: "user", content: q.trim() }, { role: "assistant", content: "" }];
    setMsgs(next);
    setText("");
    setBusy(true);
    abort.current = new AbortController();
    try {
      const ctx = buildContext(accounts, txns, notes, cards);
      await chat(ai, [{ role: "system", content: `${ASK_SYSTEM}\n\n${ctx}` }, ...next.slice(0, -1)], {
        signal: abort.current.signal,
        onToken: (tok) => setMsgs((m) => { const c = m.slice(); c[c.length - 1] = { role: "assistant", content: c[c.length - 1].content + tok }; return c; }),
      });
    } catch (e: any) {
      if (e.name !== "AbortError") setMsgs((m) => { const c = m.slice(); c[c.length - 1] = { role: "assistant", content: `Couldn't reach your AI: ${e.message}` }; return c; });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: insets.top + 8, paddingHorizontal: space.l, paddingBottom: 8 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <T v="headline" style={{ flex: 1 }}>Ask Kosh</T>
        {msgs.length ? <IconButton icon="trash" label="Clear chat" onPress={() => { abort.current?.abort(); setMsgs([]); }} /> : null}
      </View>
      {!ai ? (
        <Card style={{ margin: space.l }}>
          <T v="headline">Connect your AI first</T>
          <T v="sub" c="label2" style={{ marginTop: 4 }}>Kosh uses your own AI server, so your questions stay yours. Add its address and token in Settings.</T>
          <Button title="Open Settings" small style={{ alignSelf: "flex-start", marginTop: space.m }} onPress={() => router.replace("/settings")} />
        </Card>
      ) : (
        <FlatList
          data={msgs}
          keyExtractor={(_, i) => String(i)}
          contentContainerStyle={{ padding: space.l, gap: 10, paddingBottom: 120 }}
          ListEmptyComponent={
            <View style={{ gap: 10, marginTop: space.xl }}>
              <T v="sub" c="label2" style={{ marginBottom: 4 }}>Try</T>
              {STARTERS.map((s) => <Button key={s} title={s} kind="secondary" small style={{ alignSelf: "flex-start" }} onPress={() => send(s)} />)}
            </View>
          }
          renderItem={({ item }) => (
            <View style={{ alignSelf: item.role === "user" ? "flex-end" : "flex-start", maxWidth: "86%", borderRadius: radius.l, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: item.role === "user" ? t.accent : t.surface }}>
              <T v="callout" selectable style={{ color: item.role === "user" ? t.accentInk : t.label }}>{item.content || "…"}</T>
            </View>
          )}
        />
      )}
      {ai ? (
        <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }} style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, padding: space.m, paddingBottom: insets.bottom + space.m, backgroundColor: t.bg }}>
            <TextInput testID="ask-input" value={text} onChangeText={setText} placeholder="Ask about your money or notes" placeholderTextColor={t.label3} multiline
              style={{ flex: 1, maxHeight: 120, minHeight: 44, borderRadius: 22, backgroundColor: t.fill, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, color: t.label, fontFamily: font.regular, fontSize: 17 }} />
            {busy
              ? <IconButton icon="stop" label="Stop" size={44} bg={t.fill} onPress={() => abort.current?.abort()} />
              : <IconButton testID="ask-send" icon="send" label="Send" size={44} bg={t.accent} tint={t.accentInk} onPress={() => send(text)} />}
          </View>
        </KeyboardStickyView>
      ) : null}
    </View>
  );
}
