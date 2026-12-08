// Note editor: title, labels and blocks (text, heading, bullet, checklist, photo). Saves as you type.
// Typing "# ", "- " or "[] " at the start of a line changes its kind; Enter continues a list.
// Done items fold under "Done". Photos are stored encrypted like card photos. Scan a page to add its text.
// AI (your own server): tidy into a checklist, or summarise. Only this note's text is sent.
import { friendlyError } from "../../lib/errors";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Share, TextInput, View, type TextInputInstance, ScrollView, Pressable, BackHandler } from "react-native";
import Animated, { FadeIn, FadeOut, LinearTransition } from "react-native-reanimated";
import { KeyboardAwareScrollView, KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { chat } from "../../lib/ai";
import { openMenu } from "../../ui/menu";
import { NOTE_SYSTEM, NOTE_TOOLS, blocksToMd, mdToBlocks, parseTable, tableToMd, toolPrompt } from "../../lib/noteai";
import { jpegBase64, pickImage, readText, scanDocuments } from "../../lib/capture";
import { aiConfig, Note, useNotes, useSettings } from "../../lib/hooks";
import { allLabels, Block, BlockKind, nextKind, noteToMarkdown, progress, shortcut, words } from "../../lib/notes";
import { away, getVaultKey, deletePhoto, loadPhoto, savePhoto, useVault } from "../../lib/vault";
import { Icon, IconName } from "../../ui/Icon";
import { Chip, IconButton, Press, T, haptic } from "../../ui/kit";
import { Logo } from "../../ui/Logo";
import { toast } from "../../ui/toast";
import { font, radius, space, useTheme } from "../../ui/theme";

const COLORS = ["", "#F6E7B8", "#D9EBD2", "#D6E4F5", "#F3D9E2", "#E6DDF5", "#E9E4DA"];
const layout = LinearTransition.duration(180);

export default function NoteEditor() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const settings = useSettings();
  const notes = useNotes();
  const existing = useVault((s) => (id !== "new" ? (s.data.note[id] as Note | undefined) : undefined));
  const [title, setTitle] = useState(existing?.title || "");
  const [blocks, setBlocks] = useState<Block[]>(existing?.blocks?.length ? existing.blocks : [{ k: "t", text: "" }]);
  const [color, setColor] = useState(existing?.color || "");
  const [pinned, setPinned] = useState(!!existing?.pinned);
  const [labels, setLabels] = useState<string[]>(existing?.labels || []);
  const [archived, setArchived] = useState(!!existing?.archived);
  const [panel, setPanel] = useState<null | "colour" | "labels" | "more" | "ai">(null);
  const [scope, setScope] = useState<"note" | "line">("note");
  const [wish, setWish] = useState("");
  const [live, setLive] = useState("");
  const stop = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!panel) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { setPanel(null); return true; });
    return () => sub.remove();
  }, [panel]);
  const [focus, setFocus] = useState(0);
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const recId = useRef(existing?.id);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refs = useRef<(TextInputInstance | null)[]>([]);

  const pendingSave = useRef<(() => Promise<void>) | undefined>(undefined);
  const writes = useRef(Promise.resolve());
  const deleting = useRef(false);
  const flush = () => {
    clearTimeout(timer.current);
    const write = pendingSave.current;
    pendingSave.current = undefined;
    if (write) writes.current = writes.current.then(write).catch(() => {
      toast("Could not save this note.", { error: true });
      if (!pendingSave.current && !deleting.current) pendingSave.current = write;
    });
    return writes.current;
  };
  useEffect(() => () => {
    stop.current?.abort();
    if (!deleting.current) void flush();
  }, []);

  // Serialize snapshots so a slow first write cannot create two records for one new note.
  useEffect(() => {
    clearTimeout(timer.current);
    const empty = !title.trim() && blocks.every((b) => !b.text.trim());
    if (empty && !recId.current) { pendingSave.current = undefined; return; }
    const session = getVaultKey();
    pendingSave.current = async () => {
      if (deleting.current || !session || getVaultKey() !== session) return;
      const rec = await useVault.getState().put("note", { ...(recId.current ? { id: recId.current } : {}), title, blocks, color, pinned, labels, archived } as any);
      recId.current = rec.id;
    };
    timer.current = setTimeout(flush, 400);
    return () => clearTimeout(timer.current);
  }, [title, blocks, color, pinned, labels, archived]);

  const setBlock = (i: number, p: Partial<Block>) => setBlocks((b) => b.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const insertAt = (i: number, add: Block[], focusIt = true) => {
    setBlocks((b) => [...b.slice(0, i), ...add, ...b.slice(i)]);
    if (focusIt) setTimeout(() => refs.current[i]?.focus(), 40);
  };
  const removeAt = (i: number) => {
    if (blocks.length === 1) return setBlock(0, { k: "t", text: "" });
    setBlocks((b) => b.filter((_, j) => j !== i));
    setTimeout(() => refs.current[Math.max(0, i - 1)]?.focus(), 40);
  };
  /** Turn the focused line into a kind (or back to text if it already is one). */
  const toggleKind = (k: BlockKind) => {
    haptic.tap();
    const b = blocks[focus];
    if (!b || b.k === "p") return insertAt(blocks.length, [{ k, text: "" }]);
    setBlock(focus, { k: b.k === k ? "t" : k, done: false });
    setTimeout(() => refs.current[focus]?.focus(), 40);
  };

  const moveLine = (offset: number) => {
    const target = focus + offset;
    if (!blocks[focus] || target < 0 || target >= blocks.length) return;
    const next = blocks.slice();
    next.splice(target, 0, ...next.splice(focus, 1));
    setBlocks(next);
    setFocus(target);
    setPanel(null);
    requestAnimationFrame(() => refs.current[target]?.focus());
  };

  const addPhoto = async (fromScan: boolean) => {
    setPanel(null);
    try {
      const uris = fromScan ? await scanDocuments(4) : [await pickImage()].filter(Boolean) as string[];
      if (!uris.length) return;
      const add: Block[] = [];
      for (const uri of uris) {
        add.push({ k: "p", text: await savePhoto(await jpegBase64(uri, 1600)) });
        if (fromScan) {
          const text = (await readText(uri)).trim();
          if (text) add.push({ k: "t", text });
        }
      }
      insertAt(focus + 1, add, false);
      haptic.success();
    } catch (e: any) { toast(friendlyError(e, "Could not add the photo"), { error: true }); }
  };

  const ai = aiConfig(settings);
  /** Run a writing tool on the whole note or on the line being edited; the result replaces it, with Undo. */
  const runTool = async (ask: string, id = "custom") => {
    setPanel(null);
    if (!ai) return toast("Connect your AI in Settings first.", { error: true });
    const line = scope === "line" && blocks[focus] && blocks[focus].k !== "p" ? focus : -1;
    const src = line >= 0 ? blocksToMd([blocks[line]]) : blocksToMd(blocks, title);
    if (!src.trim()) return toast("Write something first.");
    setBusy(true);
    setLive("");
    stop.current = new AbortController();
    const before = { title, blocks };
    try {
      let out = "";
      out = await chat(ai, [{ role: "system", content: NOTE_SYSTEM }, { role: "user", content: toolPrompt(ask, src) }], {
        signal: stop.current.signal,
        onToken: (piece) => { out += piece; setLive(out.slice(-160)); },
      });
      if (id === "title") {
        const tt = out.replace(/^#+\s*/, "").replace(/["*]/g, "").split("\n")[0].trim();
        if (tt) setTitle(tt);
      } else {
        let next = mdToBlocks(out);
        if (!next.length) throw new Error("The AI reply was empty. Try again.");
        if (line >= 0) {
          setBlocks((bs) => [...bs.slice(0, line), ...next, ...bs.slice(line + 1)]);
        } else {
          // A heading that repeats the title becomes the title, not a block.
          if (next[0].k === "h" && (!title || next[0].text.toLowerCase() === title.toLowerCase())) { setTitle(next[0].text); next = next.slice(1); }
          setBlocks([...next, ...blocks.filter((x) => x.k === "p")]);
        }
      }
      haptic.success();
      toast("Done", { action: { label: "Undo", run: () => { setTitle(before.title); setBlocks(before.blocks); } } });
    } catch (e: any) {
      if (e?.name !== "AbortError") toast(friendlyError(e, "AI did not answer"), { error: true });
    } finally {
      setBusy(false);
      setLive("");
      stop.current = null;
    }
  };

  const del = async () => {
    deleting.current = true;
    pendingSave.current = undefined;
    clearTimeout(timer.current);
    await writes.current;
    if (recId.current) {
      const copy = { id: recId.current, title, blocks, color, pinned, labels, archived };
      await useVault.getState().remove("note", recId.current);
      toast("Note deleted", { action: { label: "Undo", run: () => useVault.getState().put("note", copy as any) } });
    }
    router.back();
  };

  const known = useMemo(() => [...new Set([...labels, ...allLabels(notes as any)])], [notes, labels]);
  const p = progress(blocks);
  const open = blocks.map((b, i) => ({ b, i })).filter(({ b }) => !(b.k === "c" && b.done));
  const done = blocks.map((b, i) => ({ b, i })).filter(({ b }) => b.k === "c" && b.done);
  const bg = color || t.bg;
  const edited = existing?.updatedAt ? new Date(existing.updatedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : null;

  const renderBlock = ({ b, i }: { b: Block; i: number }) => (
    <Animated.View key={i} layout={layout} entering={FadeIn.duration(140)} style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
      {b.k === "p" ? (
        <Photo id={b.text} onRemove={async () => {
          const pid = b.text;
          removeAt(i);
          await useVault.getState().binPhoto(pid, "note", recId.current, i);
          toast("Photo moved to the recycle bin", { action: { label: "Undo", run: () => insertAt(i, [{ k: "p", text: pid } as Block], false) } });
        }} />
      ) : b.k === "tb" ? (
        <TableBlock text={b.text} onChange={(text) => setBlock(i, { text })} onRemove={() => removeAt(i)} />
      ) : (
        <>
          {b.k === "c" ? (
            <Press onPress={() => { haptic.light(); setBlock(i, { done: !b.done }); }} accessibilityLabel={b.done ? "Mark not done" : "Mark done"} hitSlop={8} style={{ paddingTop: 9 }}>
              <Icon name={b.done ? "checkCircle" : "circle"} size={22} color={b.done ? t.green : t.label3} />
            </Press>
          ) : b.k === "b" ? (
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.label2, marginTop: 17, marginHorizontal: 8 }} />
          ) : null}
          <TextInput
            testID={`block-${i}`}
            ref={(r) => { refs.current[i] = r; }}
            value={b.text}
            onFocus={() => setFocus(i)}
            onChangeText={(s) => {
              const sc = b.k === "t" ? shortcut(s) : null;
              if (sc) return setBlock(i, sc);
              // Enter starts the next line: each line is its own block, so shortcuts work on every line.
              // (Pasted text with line breaks inside stays as it is.)
              if (s.endsWith("\n") && !s.slice(0, -1).includes("\n")) {
                const text = s.slice(0, -1);
                if (!text.trim() && (b.k === "c" || b.k === "b")) return setBlock(i, { k: "t", text: "" });
                setBlock(i, { text });
                return insertAt(i + 1, [{ k: nextKind({ ...b, text }), text: "" }]);
              }
              setBlock(i, { text: s });
            }}
            onKeyPress={({ nativeEvent }) => {
              if (nativeEvent.key !== "Backspace" || b.text) return;
              if (b.k !== "t") return setBlock(i, { k: "t" });
              removeAt(i);
            }}
            placeholder={i === 0 && b.k === "t" ? "Write, or type # - [] for heading, list, todo" : b.k === "c" ? "To do" : b.k === "h" ? "Heading" : ""}
            placeholderTextColor={t.label3}
            multiline
            style={{
              flex: 1, color: b.done ? t.label3 : t.label, paddingVertical: 8, textDecorationLine: b.done ? "line-through" : "none",
              ...(b.k === "h" ? { fontFamily: font.bold, fontSize: 21, lineHeight: 27, marginTop: 6 } : { fontFamily: font.regular, fontSize: 17, lineHeight: 24 }),
            }}
          />
        </>
      )}
    </Animated.View>
  );

  return (
    <View testID="note-editor" style={{ flex: 1, backgroundColor: bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.l, paddingBottom: 8 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <View style={{ flex: 1 }} />
        <IconButton icon="pin" label={pinned ? "Unpin" : "Pin"} tint={pinned ? t.accent : t.label2} onPress={() => { haptic.tap(); setPinned(!pinned); }} />
        <IconButton icon="share" label="Share as text" onPress={() => away(() => Share.share({ message: noteToMarkdown({ title, blocks }) }))} />
        <IconButton testID="note-more" icon="more" label="More" onPress={() => setPanel(panel === "more" ? null : "more")} />
      </View>

      <KeyboardAwareScrollView showsVerticalScrollIndicator={false} bottomOffset={90} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.l, paddingBottom: 200 }}>
        <TextInput testID="note-title" value={title} onChangeText={setTitle} placeholder="Title" placeholderTextColor={t.label3} autoFocus={id === "new"}
          onFocus={() => setFocus(-1)} style={{ fontFamily: font.bold, fontSize: 28, color: t.label, letterSpacing: -0.6, paddingVertical: 6 }} multiline />
        {labels.length || edited || p.total ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginBottom: 6 }}>
            {labels.map((l) => (
              <Press key={l} onPress={() => setPanel("labels")} style={{ paddingHorizontal: 10, height: 26, borderRadius: 13, backgroundColor: t.fill, justifyContent: "center" }}>
                <T v="caption" c="label2">{l}</T>
              </Press>
            ))}
            <T v="caption" c="label3">{[edited && `Edited ${edited}`, p.total ? `${p.done}/${p.total} done` : "", `${words({ title, blocks })} words`].filter(Boolean).join(" · ")}</T>
          </View>
        ) : null}
        {open.map(renderBlock)}
        {done.length ? (
          <Animated.View layout={layout} style={{ marginTop: space.m }}>
            <Press onPress={() => { haptic.tap(); setShowDone(!showDone); }} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 }}>
              <Icon name={showDone ? "down" : "right"} size={16} color={t.label2} />
              <T v="footnote" c="label2">{done.length} done</T>
            </Press>
            {showDone ? done.map(renderBlock) : null}
          </Animated.View>
        ) : null}
      </KeyboardAwareScrollView>

      {/* Any touch outside an open panel closes it. */}
      {panel ? <Pressable testID="panel-close" accessibilityLabel="Close" onPress={() => setPanel(null)} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} /> : null}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        {panel ? (
          <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(100)} style={{ marginHorizontal: space.m, marginBottom: 8, padding: space.m, borderRadius: radius.l, backgroundColor: t.surface, gap: 10, boxShadow: "0 8px 30px rgba(0,0,0,0.12)" }}>
            {panel === "colour" ? (
              <View style={{ flexDirection: "row", gap: 10, justifyContent: "space-between" }}>
                {COLORS.map((c) => (
                  <Press key={c || "none"} onPress={() => { haptic.tap(); setColor(c); }} accessibilityLabel={c ? `Colour ${c}` : "No colour"}
                    style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: c || t.bg, borderWidth: color === c ? 2.5 : 1, borderColor: color === c ? t.accent : t.sep, alignItems: "center", justifyContent: "center" }}>
                    {color === c ? <Icon name="check" size={16} color={t.accent} /> : null}
                  </Press>
                ))}
              </View>
            ) : panel === "labels" ? (
              <>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {known.map((l) => <Chip key={l} label={l} active={labels.includes(l)} onPress={() => setLabels((x) => (x.includes(l) ? x.filter((y) => y !== l) : [...x, l]))} />)}
                </View>
                <TextInput value={newLabel} onChangeText={setNewLabel} placeholder="New label" placeholderTextColor={t.label3} returnKeyType="done"
                  onSubmitEditing={() => { const l = newLabel.trim(); if (l && !labels.includes(l)) setLabels([...labels, l]); setNewLabel(""); }}
                  style={{ height: 42, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 12, color: t.label, fontFamily: font.regular, fontSize: 16 }} />
              </>
            ) : panel === "ai" ? (
              <View testID="ai-tools" style={{ gap: 10 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <T v="headline" style={{ flex: 1 }}>Kozu AI</T>
                  <Chip label="Note" active={scope === "note"} onPress={() => setScope("note")} />
                  <Chip testID="ai-line" label="Line" active={scope === "line"} onPress={() => setScope("line")} />
                  <IconButton icon="close" label="Close" size={34} bg="transparent" onPress={() => setPanel(null)} />
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <TextInput testID="ai-wish" value={wish} onChangeText={setWish} placeholder="Tell AI what to change" placeholderTextColor={t.label3} returnKeyType="send"
                    onSubmitEditing={() => { if (wish.trim()) { runTool(wish.trim() + " Keep the language unless asked."); setWish(""); } }}
                    style={{ flex: 1, height: 42, borderRadius: 21, backgroundColor: t.fill, paddingHorizontal: 14, color: t.label, fontFamily: font.regular, fontSize: 16 }} />
                  <IconButton icon="send" label="Ask AI" bg={t.accent} tint={t.accentInk} onPress={() => { if (wish.trim()) { runTool(wish.trim() + " Keep the language unless asked."); setWish(""); } }} />
                </View>
                {[["fix", "lang"], ["shape", "make"]].map((gs) => (
                  <ScrollView key={gs[0]} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
                    {NOTE_TOOLS.filter((x) => gs.includes(x.group)).map((x) => (
                      <Chip key={x.id} testID={`ai-${x.id}`} icon={x.icon as IconName} label={x.label} onPress={() => runTool(x.ask, x.id)} />
                    ))}
                  </ScrollView>
                ))}
              </View>
            ) : (
              <View style={{ gap: 2 }}>
                {focus > 0 ? <MenuRow icon="move" label="Move line up" onPress={() => moveLine(-1)} /> : null}
                {focus + 1 < blocks.length ? <MenuRow icon="move" label="Move line down" onPress={() => moveLine(1)} /> : null}
                <MenuRow icon="tag" label="Labels" onPress={() => setPanel("labels")} />
                <MenuRow icon="scan" label="Scan a page into the note" onPress={() => addPhoto(true)} />
                <MenuRow icon="ask" label="Kozu AI" onPress={() => setPanel("ai")} />
                <MenuRow icon="box" label={archived ? "Move out of archive" : "Archive"} onPress={() => { setArchived(!archived); setPanel(null); toast(archived ? "Back in notes" : "Archived"); }} />
                <MenuRow testID="note-delete" icon="trash" label="Delete" danger onPress={del} />
              </View>
            )}
          </Animated.View>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: space.m, paddingTop: 6, paddingBottom: insets.bottom + 6, borderTopWidth: 0.5, borderColor: t.sep, backgroundColor: bg }}>
          <Tool testID="add-check" icon="checklist" label="Checklist" active={blocks[focus]?.k === "c"} onPress={() => toggleKind("c")} />
          <Tool icon="bullets" label="Bullets" active={blocks[focus]?.k === "b"} onPress={() => toggleKind("b")} />
          <Tool icon="heading" label="Heading" active={blocks[focus]?.k === "h"} onPress={() => toggleKind("h")} />
          <Tool icon="photo" label="Add photo" onPress={() => addPhoto(false)} />
          <Tool icon="star" label="Colour" active={panel === "colour"} onPress={() => setPanel(panel === "colour" ? null : "colour")} swatch={color || t.surface} />
          <View style={{ flex: 1 }} />
          {busy ? (
            <Press testID="ai-stop" onPress={() => stop.current?.abort()} accessibilityLabel="Stop AI" style={{ flexDirection: "row", alignItems: "center", gap: 8, maxWidth: 190 }}>
              <T v="caption" c="label2" lines={1} style={{ flexShrink: 1 }}>{live ? live.split("\n").pop() : "Writing..."}</T>
              <Logo size={28} loading shadow={false} />
            </Press>
          ) : <Tool testID="note-ai" icon="ask" label="Kozu AI" tint={t.accent} onPress={() => setPanel(panel === "ai" ? null : "ai")} />}
        </View>
      </KeyboardStickyView>
    </View>
  );
}

function Tool({ icon, label, onPress, active, tint, glyph, swatch, testID }: { icon: IconName; label: string; onPress: () => void; active?: boolean; tint?: string; glyph?: string; swatch?: string; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={onPress} accessibilityLabel={label} hitSlop={4} scaleTo={0.9}
      style={{ width: 42, height: 42, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: active ? t.accentSoft : "transparent" }}>
      {swatch ? <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: swatch, borderWidth: 1.5, borderColor: t.label3 }} />
        : glyph ? <T style={{ fontFamily: font.bold, fontSize: glyph === "•" ? 26 : 18, color: active ? t.accent : t.label2, lineHeight: 26 }}>{glyph}</T>
        : <Icon name={icon} size={22} color={tint || (active ? t.accent : t.label2)} />}
    </Press>
  );
}

function MenuRow({ icon, label, onPress, danger, testID }: { icon: IconName; label: string; onPress: () => void; danger?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 12, height: 46, paddingHorizontal: 6, borderRadius: radius.m }}>
      <Icon name={icon} size={20} color={danger ? t.red : t.label2} />
      <T v="callout" c={danger ? "red" : "label"}>{label}</T>
    </Press>
  );
}

function Photo({ id, onRemove }: { id: string; onRemove: () => void }) {
  const [uri, setUri] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  const t = useTheme();
  useEffect(() => { loadPhoto(id).then(setUri); }, [id]);
  return (
    <Press onLongPress={() => { haptic.medium(); setAsk(true); }} onPress={() => setAsk(false)} scaleTo={0.99} style={{ flex: 1, marginVertical: 6 }}>
      {uri ? <Image source={{ uri }} style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: radius.l }} contentFit="cover" transition={150} />
        : <View style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: radius.l, backgroundColor: t.fill }} />}
      {ask ? (
        <Press onPress={onRemove} style={{ position: "absolute", top: 10, right: 10, flexDirection: "row", gap: 6, alignItems: "center", paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: t.red }}>
          <Icon name="trash" size={16} color="#fff" />
          <T v="label" style={{ color: "#fff" }}>Remove</T>
        </Press>
      ) : null}
    </Press>
  );
}

/** A table in a note: scroll sideways, tap a cell to edit, add a row, long-press to remove the table. */
function TableBlock({ text, onChange, onRemove }: { text: string; onChange: (t: string) => void; onRemove: () => void }) {
  const t = useTheme();
  const rows = parseTable(text);
  if (!rows.length) return null;
  const n = Math.max(...rows.map((r) => r.length));
  const set = (ri: number, ci: number, v: string) => onChange(tableToMd(rows.map((r, i) => (i === ri ? Array.from({ length: n }, (_, j) => (j === ci ? v : r[j] || "")) : r))));
  const num = (v: string) => /^[₹$€£¥\s\d,.\-+%]+$/.test(v) && /\d/.test(v);
  return (
    <View style={{ flex: 1, marginVertical: 6 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Press onLongPress={() => openMenu({ title: "Table", items: [{ label: "Remove table", icon: "trash", danger: true, onPress: onRemove }] })} scaleTo={1}
          style={{ borderRadius: radius.m, borderWidth: 0.5, borderColor: t.sep, overflow: "hidden", backgroundColor: t.surface }}>
          {rows.map((r, ri) => (
            <View key={ri} style={{ flexDirection: "row", backgroundColor: ri === 0 ? t.fill : "transparent", borderTopWidth: ri ? 0.5 : 0, borderColor: t.sep }}>
              {Array.from({ length: n }, (_, ci) => (
                <TextInput key={ci} value={r[ci] || ""} onChangeText={(v) => set(ri, ci, v)} multiline
                  style={{ minWidth: 96, maxWidth: 220, paddingHorizontal: 10, paddingVertical: 8, borderLeftWidth: ci ? 0.5 : 0, borderColor: t.sep, color: t.label,
                    fontFamily: ri === 0 ? font.semibold : font.regular, fontSize: 15, textAlign: ri && num(r[ci] || "") ? "right" : "left", fontVariant: ["tabular-nums"] }} />
              ))}
            </View>
          ))}
        </Press>
      </ScrollView>
      <Press onPress={() => onChange(tableToMd([...rows, []]))} style={{ alignSelf: "flex-start", paddingVertical: 6, paddingHorizontal: 4 }}>
        <T v="footnote" c="accent">+ Row</T>
      </Press>
    </View>
  );
}
