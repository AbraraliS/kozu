// Ask Kosh: streaming chat with your own AI server about your money and notes.
// Card and ID numbers never go into the prompt (lib/context.ts).
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { FlatList, TextInput, View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ASK_SYSTEM, chat } from "../lib/ai";
import { buildContext } from "../lib/context";
import { aiConfig, useBalances, useCards, useNotes, useSettings } from "../lib/hooks";
import { Button, Card, IconButton, T, haptic, Empty, Row } from "../ui/kit";
import { NavHeader } from "../ui/Screen";
import { Logo } from "../ui/Logo";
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
  const { q: firstQ } = useLocalSearchParams<{ q?: string }>();
  useEffect(() => { if (firstQ && ai) setTimeout(() => send(firstQ), 250); }, []);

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
        <View style={{ flex: 1 }}><NavHeader title="Ask Kosh" right={msgs.length ? <IconButton icon="trash" label="Clear chat" onPress={() => { abort.current?.abort(); setMsgs([]); }} /> : undefined} /></View>
      </View>
      {!ai ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: space.xl, paddingBottom: insets.bottom + 80 }}>
          <Logo size={72} animate />
          <Empty title="Ask about your money" sub="Connect your own AI server once. Your questions never leave it." action="Connect AI"
            onAction={() => router.replace({ pathname: "/settings", params: { section: "ai" } })} />
        </View>
      ) : (
        <FlatList showsVerticalScrollIndicator={false}
          data={msgs}
          keyExtractor={(_, i) => String(i)}
          contentContainerStyle={{ padding: space.l, gap: 10, paddingBottom: 120 }}
          ListEmptyComponent={
            <View style={{ alignItems: "center", marginTop: space.xl, gap: space.l }}>
              <Logo size={56} />
              <Card pad={false} style={{ alignSelf: "stretch" }}>
                {STARTERS.map((q, i) => <Row key={q} icon="ask" tint={t.accent} title={q} last={i === STARTERS.length - 1} onPress={() => send(q)} />)}
              </Card>
            </View>
          }
          renderItem={({ item }) => (
            <View style={{ alignSelf: item.role === "user" ? "flex-end" : "flex-start", maxWidth: "86%", borderRadius: radius.l, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: item.role === "user" ? t.accent : t.surface }}>
              {item.content ? <T v="callout" selectable style={{ color: item.role === "user" ? t.accentInk : t.label }}>{item.content}</T> : <Logo size={26} loading shadow={false} />}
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
