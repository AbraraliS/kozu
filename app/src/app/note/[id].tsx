// Note editor: a title and blocks (text or checklist item). Saves as you type.
// AI: tidy into a checklist, or summarise. Only this note's text goes to your own AI server.
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { TextInput, View, type TextInputInstance } from "react-native";
import { KeyboardAwareScrollView, KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { chat, extractJson } from "../../lib/ai";
import { aiConfig, Block, Note, useSettings } from "../../lib/hooks";
import { useVault } from "../../lib/vault";
import { Icon } from "../../ui/Icon";
import { IconButton, Press, T, haptic } from "../../ui/kit";
import { toast } from "../../ui/toast";
import { font, space, useTheme } from "../../ui/theme";

const COLORS = ["", "#F6E7B8", "#D9EBD2", "#D6E4F5", "#F3D9E2", "#E6DDF5"];

export default function NoteEditor() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const settings = useSettings();
  const existing = useVault((s) => (id !== "new" ? (s.data.note[id] as Note | undefined) : undefined));
  const [title, setTitle] = useState(existing?.title || "");
  const [blocks, setBlocks] = useState<Block[]>(existing?.blocks?.length ? existing.blocks : [{ k: "t", text: "" }]);
  const [color, setColor] = useState(existing?.color || "");
  const [pinned, setPinned] = useState(!!existing?.pinned);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(false);
  const recId = useRef(existing?.id);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refs = useRef<(TextInputInstance | null)[]>([]);

  // Save shortly after the last change; an empty new note is never saved.
  useEffect(() => {
    clearTimeout(timer.current);
    const empty = !title.trim() && blocks.every((b) => !b.text.trim());
    if (empty && !recId.current) return;
    timer.current = setTimeout(async () => {
      const rec = await useVault.getState().put("note", { ...(recId.current ? { id: recId.current } : {}), title, blocks, color, pinned } as any);
      recId.current = rec.id;
    }, 400);
    return () => clearTimeout(timer.current);
  }, [title, blocks, color, pinned]);

  const setBlock = (i: number, p: Partial<Block>) => setBlocks((b) => b.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const addAfter = (i: number, k: Block["k"]) => {
    setBlocks((b) => [...b.slice(0, i + 1), { k, text: "" }, ...b.slice(i + 1)]);
    setTimeout(() => refs.current[i + 1]?.focus(), 30);
  };
  const removeAt = (i: number) => {
    if (blocks.length === 1) return setBlock(0, { k: "t", text: "" });
    setBlocks((b) => b.filter((_, j) => j !== i));
    setTimeout(() => refs.current[Math.max(0, i - 1)]?.focus(), 30);
  };

  const ai = aiConfig(settings);
  const runAi = async (mode: "list" | "sum") => {
    if (!ai) return toast("Add your AI server in Settings first.", { error: true });
    setBusy(true);
    try {
      const text = [title, ...blocks.map((b) => (b.k === "c" ? `- ${b.text}` : b.text))].join("\n");
      const prompt = mode === "list"
        ? `Turn this note into a clean checklist. Keep the language the note is written in. Reply only JSON: {"title": string, "items": string[]}\n\n${text}`
        : `Summarise this note in 2-4 short lines, same language. Reply only JSON: {"summary": string}\n\n${text}`;
      const out = await chat(ai, [{ role: "user", content: prompt }], { json: true });
      const j = extractJson<any>(out);
      if (mode === "list" && j?.items?.length) {
        const before = { title, blocks };
        if (j.title && !title) setTitle(j.title);
        setBlocks(j.items.map((s: string) => ({ k: "c", text: String(s) })));
        toast("Made a checklist", { action: { label: "Undo", run: () => { setTitle(before.title); setBlocks(before.blocks); } } });
      } else if (mode === "sum" && j?.summary) {
        setBlocks((b) => [{ k: "t", text: `Summary: ${j.summary}` }, ...b]);
      } else toast("The AI reply was empty. Try again.", { error: true });
      haptic.success();
    } catch (e: any) {
      toast(e.message, { error: true });
    } finally {
      setBusy(false);
    }
  };

  const bg = color || t.bg;
  return (
    <View style={{ flex: 1, backgroundColor: bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.l, paddingBottom: 8 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <View style={{ flex: 1 }} />
        <IconButton icon="pin" label={pinned ? "Unpin" : "Pin"} tint={pinned ? t.accent : t.label2} onPress={() => { haptic.tap(); setPinned(!pinned); }} />
        {recId.current ? (
          <IconButton testID="note-delete" icon="trash" label="Delete note" tint={del ? t.red : t.label2} onPress={async () => {
            if (!del) { setDel(true); return toast("Tap the bin again to delete"); }
            clearTimeout(timer.current);
            await useVault.getState().remove("note", recId.current!);
            router.back();
          }} />
        ) : null}
      </View>
      <KeyboardAwareScrollView bottomOffset={80} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: 160 }}>
        <TextInput testID="note-title" value={title} onChangeText={setTitle} placeholder="Title" placeholderTextColor={t.label3} autoFocus={id === "new"}
          style={{ fontFamily: font.bold, fontSize: 28, color: t.label, letterSpacing: -0.6, paddingVertical: 8 }} multiline />
        {blocks.map((b, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
            {b.k === "c" ? (
              <Press onPress={() => { haptic.light(); setBlock(i, { done: !b.done }); }} accessibilityLabel={b.done ? "Mark not done" : "Mark done"} style={{ paddingTop: 10 }}>
                <Icon name={b.done ? "checkCircle" : "circle"} size={22} color={b.done ? t.green : t.label3} />
              </Press>
            ) : null}
            <TextInput
              testID={`block-${i}`}
              ref={(r) => { refs.current[i] = r; }}
              value={b.text}
              onChangeText={(s) => {
                // Enter on a checklist item starts the next item (single-line items).
                if (b.k === "c" && s.endsWith("\n")) { setBlock(i, { text: s.slice(0, -1) }); return addAfter(i, "c"); }
                setBlock(i, { text: s });
              }}
              onKeyPress={({ nativeEvent }) => { if (nativeEvent.key === "Backspace" && !b.text) removeAt(i); }}
              placeholder={i === 0 && b.k === "t" ? "Write something…" : b.k === "c" ? "Item" : ""}
              placeholderTextColor={t.label3}
              multiline
              style={{ flex: 1, fontFamily: font.regular, fontSize: 17, lineHeight: 24, color: b.done ? t.label3 : t.label, paddingVertical: 8, textDecorationLine: b.done ? "line-through" : "none" }}
            />
          </View>
        ))}
      </KeyboardAwareScrollView>
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: space.l, paddingTop: 8, paddingBottom: insets.bottom + 8, borderTopWidth: 0.5, borderColor: t.sep, backgroundColor: bg }}>
          <IconButton testID="add-check" icon="checklist" label="Add checklist item" onPress={() => addAfter(blocks.length - 1, "c")} />
          {COLORS.map((c) => (
            <Press key={c || "none"} onPress={() => setColor(c)} accessibilityLabel={c ? `Colour ${c}` : "No colour"}
              style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: c || t.surface, borderWidth: color === c ? 2.5 : 1, borderColor: color === c ? t.accent : t.sep }} />
          ))}
          <View style={{ flex: 1 }} />
          <IconButton icon="checklist" label="AI: make a checklist" tint={t.accent} onPress={() => runAi("list")} />
          <IconButton icon="ask" label="AI: summarise" tint={t.accent} onPress={() => runAi("sum")} />
        </View>
        {busy ? <T v="caption" c="label2" center style={{ position: "absolute", top: -22, left: 0, right: 0 }}>Your AI is thinking…</T> : null}
      </KeyboardStickyView>
    </View>
  );
}
