// The line-by-line editor shared by notes and the diary: every line is a block (text, heading, list, checklist,
// quote, callout, toggle, code, table, photo). Marks typed at the start of a line ("# ", "- ", "[] ", "1. ") change it
// at once. useBlocks holds the editing, <BlockLines> draws the lines, <BlockBar> the tools above the keyboard.
// The parent owns the blocks, so it can save them at any moment without asking a native view.
import * as Clipboard from "expo-clipboard";
import { Image } from "expo-image";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BackHandler, Keyboard, Pressable, ScrollView, TextInput, View, type TextInputInstance } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import { jpegBase64, pickImage, readText, scanDocuments } from "../../lib/capture";
import { friendlyError } from "../../lib/errors";
import { parseTable, tableToMd } from "../../lib/noteai";
import {
  backspace, blocksToMarkdown, canIndent, completeLink, emptyEnter, enterAt, indent, keepIds, linkQuery, mergeUp, moveBy, numbering, pasteLines,
  removeLines, shortcut, slashItems, slashQuery, splitEnter, turnLines, visibleIndices, type Block, type BlockKind, type SlashItem,
} from "../../lib/notes";
import { loadPhoto, savePhoto, useVault } from "../../lib/vault";
import { Glass } from "../../ui/Glass";
import { Icon, type IconName } from "../../ui/Icon";
import { Chip, Press, T, haptic } from "../../ui/kit";
import { openMenu } from "../../ui/menu";
import { toast } from "../../ui/toast";
import { font, radius, space, useTheme } from "../../ui/theme";

const layout = LinearTransition.duration(180);
let lineId = 0;

type Opts = {
  blocks: Block[];
  setBlocks: (next: Block[] | ((b: Block[]) => Block[])) => void;
  /** Titles offered after "[[" (notes only). */
  titles?: { id: string; title: string }[];
  /** The record a removed photo came from, for the recycle bin. */
  photoOwner?: () => { type: "note" | "diary"; id?: string };
};

export function useBlocks({ blocks, setBlocks, titles, photoOwner }: Opts) {
  const [focus, setFocus] = useState(-1);
  // A line has the keyboard. Going from one line to the next blurs and focuses, so "off" waits a moment.
  const [writing, setOn] = useState(false);
  const off = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setWriting = (on: boolean) => { clearTimeout(off.current); if (on) setOn(true); else off.current = setTimeout(() => setOn(false), 150); };
  useEffect(() => () => clearTimeout(off.current), []);
  const [picked, setPicked] = useState<number[] | null>(null);
  const [inserting, setInserting] = useState(false);
  const refs = useRef<(TextInputInstance | null)[]>([]);
  // Where the cursor is in each line (Backspace at the very start joins the line to the one above).
  const carets = useRef<Record<number, { start: number; end: number }>>({});
  const lastPick = useRef(-1);
  // Line ids live beside the blocks (never saved), so a new line does not redraw all the ones below it.
  const track = useRef<{ blocks: Block[]; ids: number[] }>({ blocks: [], ids: [] });
  const ids = keepIds(track.current.blocks, track.current.ids, blocks, () => ++lineId);
  track.current = { blocks, ids };

  useEffect(() => {
    if (!picked) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { setPicked(null); return true; });
    return () => sub.remove();
  }, [!!picked]);

  const setBlock = (i: number, p: Partial<Block>) => setBlocks((b) => b.map((x, j) => (j === i ? { ...x, ...p } : x)));
  /** Put the cursor in line i at position at (-1 = end), once the line has rendered. */
  const focusAt = (i: number, at = -1) => {
    setFocus(i);
    setTimeout(() => {
      const r = refs.current[i];
      r?.focus();
      const len = track.current.blocks[i]?.text.length ?? 0;
      if (r) r.setSelection?.(at < 0 ? len : at, at < 0 ? len : at);
    }, 40);
  };
  const insertAt = (i: number, add: Block[], focusIt = true) => {
    setBlocks((b) => [...b.slice(0, i), ...add, ...b.slice(i)]);
    if (focusIt) focusAt(i, 0);
  };
  const removeAt = (i: number) => {
    if (blocks.length === 1) return setBlocks([{ k: "t", text: "" }]);
    setBlocks((b) => b.filter((_, j) => j !== i));
    focusAt(Math.max(0, i - 1));
  };
  const type = (i: number, s: string) => {
    const b = blocks[i];
    const sc = b.k === "t" ? shortcut(s) : null;
    if (sc) return setBlock(i, sc);
    if (b.k !== "cd") {
      const split = splitEnter(b.text, s);
      if (split) {
        // Enter on an empty list item steps out a level, then back to plain text.
        const out = !b.text.trim() ? emptyEnter(b) : null;
        if (out) return setBlock(i, out);
        const r = enterAt(blocks, i, split.before, split.after);
        setBlocks(r.blocks);
        return focusAt(r.focus, r.caret);
      }
      // Several lines pasted at once: one block per line.
      const pasted = s.length - b.text.length > 1 ? pasteLines(blocks.map((x, j) => (j === i ? { ...x, text: s } : x)), i, s) : null;
      if (pasted) {
        setBlocks(pasted);
        return focusAt(i + pasted.length - blocks.length);
      }
    }
    setBlock(i, { text: s });
  };
  const back = (i: number) => {
    const b = blocks[i];
    const c = carets.current[i];
    // Only at the very start of the line (an empty line is always at its start).
    if (b.text && !(c && c.start === 0 && c.end === 0)) return;
    const act = backspace(b);
    if (act === "outdent") return setBlocks(indent(blocks, i, -1));
    if (act === "plain") return setBlock(i, { k: "t", done: undefined, lv: undefined });
    const m = mergeUp(blocks, i);
    if (!m) return b.text ? undefined : removeAt(i);
    haptic.tap();
    setBlocks(m.blocks);
    focusAt(m.focus, m.caret);
  };
  const addPhoto = async (fromScan: boolean) => {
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
      // A line to go on writing on, when the photo would be the last thing on the page.
      const at = focus >= 0 ? focus + 1 : blocks.length;
      if (at >= blocks.length && add[add.length - 1].k === "p") add.push({ k: "t", text: "" });
      insertAt(at, add, false);
      haptic.success();
    } catch (e: any) { toast(friendlyError(e, "Could not add the photo"), { error: true }); }
  };
  const removePhoto = async (i: number) => {
    const block = blocks[i];
    const owner = photoOwner?.();
    removeAt(i);
    await useVault.getState().binPhoto(block.text, owner?.type || "note", owner?.id, i);
    toast("Photo moved to the recycle bin", { action: { label: "Undo", run: () => insertAt(i, [block], false) } });
  };
  const choose = (item: SlashItem, i: number) => {
    haptic.tap();
    setInserting(false);
    if (item.id === "link") { setBlock(i, { text: "[[" }); return focusAt(i); }
    if (item.id === "photo") { setBlock(i, { text: "" }); return void addPhoto(false); }
    if (item.id === "tb") return setBlock(i, { k: "tb", text: tableToMd([["", ""], ["", ""]]) });
    if (item.id === "hr") { setBlocks((b) => [...b.slice(0, i), { k: "hr", text: "" }, { k: "t", text: "" }, ...b.slice(i + 1)]); return focusAt(i + 1, 0); }
    setBlock(i, { ...item.block, text: "" } as Partial<Block>);
    focusAt(i, 0);
  };
  /** From the + button: use the empty line you are on, or open a new one under it. */
  const insert = (item: SlashItem) => {
    const b = blocks[focus];
    if (b && b.k === "t" && !b.text.trim()) return choose(item, focus);
    const at = focus >= 0 ? focus + 1 : blocks.length;
    setBlocks((x) => [...x.slice(0, at), { k: "t", text: "" }, ...x.slice(at)]);
    setTimeout(() => act.current.choose(item, at), 30);
  };
  /** Turn the focused line into a kind (or back to text if it already is one). */
  const toggleKind = (k: BlockKind) => {
    haptic.tap();
    const b = blocks[focus];
    if (!b || b.k === "p" || b.k === "tb" || b.k === "hr") return insertAt(blocks.length, [{ k, text: "" }]);
    setBlock(focus, { k: b.k === k ? "t" : k, done: k === "c" && b.k !== k ? false : undefined, lv: undefined });
    focusAt(focus, carets.current[focus]?.start ?? -1);
  };
  const shiftLine = (d: 1 | -1) => {
    if (!canIndent(blocks[focus])) return;
    haptic.tap();
    setBlocks(indent(blocks, focus, d));
    focusAt(focus, carets.current[focus]?.start ?? -1);
  };
  const moveLine = (dir: 1 | -1) => {
    if (!blocks[focus]) return;
    const r = moveBy(blocks, focus, dir);
    haptic.tap();
    setBlocks(r.blocks);
    focusAt(r.at);
  };
  /** Tap below the last line: carry on writing there. */
  const writeBelow = () => {
    const last = blocks[blocks.length - 1];
    if (last && last.k === "t" && !last.text) return focusAt(blocks.length - 1);
    insertAt(blocks.length, [{ k: "t", text: "" }]);
  };

  // Picking lines: tap one, or hold one to take everything up to it.
  const togglePick = (i: number) => { haptic.tap(); lastPick.current = i; setPicked((p) => (p ? (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]) : [i])); };
  const pickUpTo = (i: number) => {
    const from = lastPick.current < 0 ? i : lastPick.current;
    haptic.medium();
    lastPick.current = i;
    setPicked((p) => [...new Set([...(p || []), ...Array.from({ length: Math.abs(i - from) + 1 }, (_, n) => Math.min(i, from) + n)])]);
  };
  const startPicking = () => { Keyboard.dismiss(); lastPick.current = focus; setPicked(focus >= 0 && blocks[focus] ? [focus] : []); };
  const pickedLines = useMemo(() => (picked ? [...picked].filter((i) => i < blocks.length).sort((a, b) => a - b) : []), [picked, blocks]);
  const deletePicked = () => {
    if (!pickedLines.length) return;
    haptic.medium();
    const before = blocks;
    setBlocks(removeLines(blocks, pickedLines));
    setPicked(null);
    setFocus(-1);
    toast(`${pickedLines.length} line${pickedLines.length > 1 ? "s" : ""} deleted`, { action: { label: "Undo", run: () => setBlocks(before) } });
  };
  const copyPicked = async () => {
    if (!pickedLines.length) return;
    await Clipboard.setStringAsync(blocksToMarkdown(pickedLines.map((i) => blocks[i])));
    haptic.success();
    setPicked(null);
    toast("Copied");
  };
  const turnPicked = (k: BlockKind) => { setBlocks(turnLines(blocks, pickedLines, k)); setPicked(null); };

  const focusText = blocks[focus]?.text ?? "";
  const slash = focus >= 0 && blocks[focus]?.k === "t" ? slashQuery(focusText) : null;
  const lq = titles && focus >= 0 && blocks[focus] && blocks[focus].k !== "cd" ? linkQuery(focusText) : null;
  const linkHits = useMemo(() => (lq === null || !titles ? [] : titles.filter((n) => n.title.trim() && n.title.toLowerCase().includes(lq.toLowerCase())).slice(0, 6)), [lq, titles]);
  const pickLink = (title: string) => { haptic.tap(); setBlock(focus, { text: completeLink(focusText, title) }); focusAt(focus); };

  const actions = { setBlock, setBlocks, type, back, choose, removeAt, removePhoto, togglePick, pickUpTo, setFocus, setWriting };
  // Lines call through this, so their props stay the same and only an edited line redraws.
  const act = useRef(actions);
  act.current = actions;
  return {
    ...actions, act, refs, carets, ids, blocks, focus, focusAt, writing, picked, pickedLines, setPicked, startPicking, deletePicked, copyPicked, turnPicked,
    inserting, setInserting, insert, insertAt, toggleKind, shiftLine, moveLine, addPhoto, writeBelow, slash, linkHits, pickLink,
  };
}
export type BlockEditor = ReturnType<typeof useBlocks>;

/** The lines. Ticked checklist items fold under "Done" at the end when foldDone is set. */
export function BlockLines({ ed, placeholder, foldDone, minTail = 120 }: { ed: BlockEditor; placeholder: string; foldDone?: boolean; minTail?: number }) {
  const t = useTheme();
  const [showDone, setShowDone] = useState(false);
  const { blocks, ids, picked } = ed;
  const nums = useMemo(() => numbering(blocks), [blocks]);
  const vis = useMemo(() => visibleIndices(blocks), [blocks]);
  const isDone = (i: number) => !!foldDone && blocks[i].k === "c" && !!blocks[i].done;
  const done = vis.filter(isDone);
  const line = (i: number) => (
    <Line key={ids[i]} b={blocks[i]} i={i} num={nums[i]} picking={!!picked} on={!!picked?.includes(i)} hint={blocks.length === 1 && blocks[i].k === "t" ? placeholder : undefined}
      act={ed.act} refs={ed.refs} carets={ed.carets} />
  );
  return (
    <>
      {vis.filter((i) => !isDone(i)).map(line)}
      {done.length ? (
        <Animated.View layout={layout} style={{ marginTop: space.m }}>
          <Press onPress={() => { haptic.tap(); setShowDone(!showDone); }} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}>
            <Icon name={showDone ? "down" : "right"} size={16} color={t.label2} />
            <T v="footnote" c="label2">{done.length} done</T>
          </Press>
          {showDone || picked ? done.map(line) : null}
        </Animated.View>
      ) : null}
      {!picked ? <Pressable testID="write-below" accessibilityLabel="Write below" onPress={ed.writeBelow} style={{ minHeight: minTail }} /> : null}
    </>
  );
}

type LineProps = { b: Block; i: number; num?: number; picking: boolean; on: boolean; hint?: string; act: BlockEditor["act"]; refs: BlockEditor["refs"]; carets: BlockEditor["carets"] };
const HINT: Partial<Record<BlockKind, string>> = { c: "To do", b: "List", n: "List", h: "Heading", tg: "Toggle", co: "Callout", q: "Quote", cd: "Code" };

const Line = memo(function Line({ b, i, num, picking, on, hint, act, refs, carets }: LineProps) {
  const t = useTheme();
  const boxed = b.k === "co" ? t.accentSoft : b.k === "cd" ? t.fill : null;
  const lead = { height: 40, alignItems: "center", justifyContent: "center" } as const;
  return (
    <Animated.View layout={layout} entering={FadeIn.duration(140)}
      style={[{ flexDirection: "row", alignItems: "flex-start", gap: 10, marginLeft: (b.ind || 0) * 20 },
        boxed ? { backgroundColor: boxed, borderRadius: radius.m, paddingHorizontal: 10, marginVertical: 3 } : null,
        on ? { backgroundColor: t.accentSoft, borderRadius: radius.m } : null]}>
      {picking ? (
        // Selecting lines: the whole line is one big tap target with a tick.
        <Pressable testID={`pick-${i}`} onPress={() => act.current.togglePick(i)} onLongPress={() => act.current.pickUpTo(i)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
          accessibilityLabel={b.text || "Empty line"} accessibilityHint="Hold to select every line up to this one"
          style={{ position: "absolute", inset: 0, zIndex: 2, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", paddingRight: 4 }}>
          <Icon name={on ? "checkCircle" : "circle"} size={22} color={on ? t.accent : t.label3} />
        </Pressable>
      ) : null}
      {b.k === "hr" ? (
        <Press onLongPress={() => openMenu({ title: "Divider", items: [{ label: "Remove", icon: "trash", danger: true, onPress: () => act.current.removeAt(i) }] })} style={{ flex: 1, paddingVertical: 14 }} accessibilityLabel="Divider. Hold to remove">
          <View style={{ height: 1, backgroundColor: t.sep }} />
        </Press>
      ) : b.k === "p" ? (
        <Photo id={b.text} onRemove={() => act.current.removePhoto(i)} />
      ) : b.k === "tb" ? (
        <TableBlock text={b.text} onChange={(text) => act.current.setBlock(i, { text })} onRemove={() => act.current.removeAt(i)} />
      ) : (
        <>
          {b.k === "c" ? (
            <Press testID={`tick-${i}`} onPress={() => { haptic.light(); act.current.setBlock(i, { done: !b.done }); }} accessibilityRole="checkbox" accessibilityState={{ checked: !!b.done }} accessibilityLabel={b.text || "To do"} hitSlop={{ left: 12, right: 4 }} style={[lead, { width: 26 }]}>
              <Icon name={b.done ? "checkCircle" : "circle"} size={22} color={b.done ? t.green : t.label3} weight={b.done ? "fill" : "regular"} />
            </Press>
          ) : b.k === "b" ? (
            <View style={[lead, { width: 18 }]}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.label2 }} /></View>
          ) : b.k === "n" ? (
            <View style={[lead, { minWidth: 22, alignItems: "flex-end" }]}><T v="callout" c="label2" num>{num}.</T></View>
          ) : b.k === "q" ? (
            <View style={{ width: 3, alignSelf: "stretch", borderRadius: 2, backgroundColor: t.accent, marginVertical: 6, marginLeft: 4 }} />
          ) : b.k === "co" ? (
            <View style={lead}><Icon name="callout" size={18} color={t.accent} /></View>
          ) : b.k === "tg" ? (
            <Press onPress={() => { haptic.tap(); act.current.setBlock(i, { fold: !b.fold }); }} accessibilityRole="button" accessibilityLabel={b.fold ? "Open" : "Close"} hitSlop={10} style={[lead, { width: 22 }]}>
              <Icon name={b.fold ? "right" : "down"} size={16} color={t.label2} />
            </Press>
          ) : null}
          <TextInput
            testID={`block-${i}`}
            ref={(r) => { refs.current[i] = r; }}
            value={b.text}
            onFocus={() => { act.current.setFocus(i); act.current.setWriting(true); }}
            onBlur={() => act.current.setWriting(false)}
            onSelectionChange={(e) => { carets.current[i] = e.nativeEvent.selection; }}
            onChangeText={(s) => act.current.type(i, s)}
            onKeyPress={({ nativeEvent }) => { if (nativeEvent.key === "Backspace") act.current.back(i); }}
            placeholder={hint || HINT[b.k] || ""}
            placeholderTextColor={t.label3}
            selectionColor={t.accent}
            multiline
            scrollEnabled={false}
            editable={!picking}
            style={{
              flex: 1, color: b.done ? t.label3 : t.label, paddingVertical: 8, textDecorationLine: b.done ? "line-through" : "none",
              ...(b.k === "h" ? { fontFamily: font.bold, fontSize: b.lv === 3 ? 17 : b.lv === 2 ? 19 : 22, lineHeight: b.lv === 3 ? 23 : 28, marginTop: 6 }
                : b.k === "cd" ? { fontFamily: "monospace", fontSize: 14, lineHeight: 20 }
                : b.k === "q" ? { fontFamily: font.regular, fontStyle: "italic", fontSize: 17, lineHeight: 24 }
                : b.k === "tg" ? { fontFamily: font.semibold, fontSize: 17, lineHeight: 24 }
                : { fontFamily: font.regular, fontSize: 17, lineHeight: 24 }),
            }}
          />
        </>
      )}
    </Animated.View>
  );
});

/** Tools for the line you are on. `more` adds the page's own tools after them; `end` sits at the right edge. */
export function BlockBar({ ed, more, end, bottom = 0, bg }: { ed: BlockEditor; more?: ReactNode; end?: ReactNode; bottom?: number; bg?: string }) {
  const t = useTheme();
  const b = ed.blocks[ed.focus];
  const chips = ed.slash !== null ? slashItems(ed.slash) : ed.inserting ? slashItems("") : null;
  const row = { flexDirection: "row", alignItems: "center", paddingHorizontal: space.s, paddingTop: 6, paddingBottom: bottom + 6, borderTopWidth: 0.5, borderColor: t.sep, backgroundColor: bg || t.bg } as const;
  if (ed.picked) return (
    <View testID="select-bar" style={[row, { gap: 4 }]}>
      <Tool testID="select-done" icon="close" label="Done" onPress={() => ed.setPicked(null)} />
      <T v="callout" num style={{ minWidth: 28 }}>{ed.pickedLines.length}</T>
      <Tool testID="select-all" icon="checklist" label="Select all" active={ed.pickedLines.length === ed.blocks.length} onPress={() => { haptic.tap(); ed.setPicked(ed.pickedLines.length === ed.blocks.length ? [] : ed.blocks.map((_, j) => j)); }} />
      <View style={{ flex: 1 }} />
      <Tool testID="select-copy" icon="copy" label="Copy" onPress={ed.copyPicked} />
      <Tool testID="select-turn" icon="edit" label="Turn into" onPress={() => { if (ed.pickedLines.length) openMenu({ title: "Turn into", items: [
        { label: "Text", icon: "notes", onPress: () => ed.turnPicked("t") },
        { label: "Checklist", icon: "checklist", onPress: () => ed.turnPicked("c") },
        { label: "Bullets", icon: "bullets", onPress: () => ed.turnPicked("b") },
        { label: "Numbered", icon: "numbers", onPress: () => ed.turnPicked("n") },
        { label: "Heading", icon: "heading", onPress: () => ed.turnPicked("h") },
        { label: "Quote", icon: "quote", onPress: () => ed.turnPicked("q") },
      ] }); }} />
      <Tool testID="select-delete" icon="trash" label="Delete" tint={t.red} onPress={ed.deletePicked} />
    </View>
  );
  return (
    <>
      {chips || ed.linkHits.length ? (
        <Animated.View entering={FadeIn.duration(120)} style={{ marginHorizontal: space.m, marginBottom: 8 }}>
          <Glass radius={radius.l} style={{ paddingVertical: 8 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 6, paddingHorizontal: 8 }}>
              {chips ? chips.map((x) => <Chip key={x.id} testID={`${ed.slash !== null ? "slash" : "insert"}-${x.id}`} label={`${x.glyph}  ${x.label}`} onPress={() => (ed.slash !== null ? ed.choose(x, ed.focus) : ed.insert(x))} />)
                : ed.linkHits.map((n) => <Chip key={n.id} icon="link" label={n.title} onPress={() => ed.pickLink(n.title)} />)}
            </ScrollView>
          </Glass>
        </Animated.View>
      ) : null}
      <View style={row}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={{ flex: 1 }} contentContainerStyle={{ gap: 2, alignItems: "center" }}>
          <Tool testID="note-insert" icon="add" label="Insert a block" active={ed.inserting} onPress={() => { haptic.tap(); ed.setInserting(!ed.inserting); }} />
          <Tool testID="add-check" icon="checklist" label="Checklist" active={b?.k === "c"} onPress={() => ed.toggleKind("c")} />
          <Tool testID="add-bullet" icon="bullets" label="Bullets" active={b?.k === "b"} onPress={() => ed.toggleKind("b")} />
          <Tool testID="add-heading" icon="heading" label="Heading" active={b?.k === "h"} onPress={() => ed.toggleKind("h")} />
          {canIndent(b) ? <Tool icon="right" label="Indent" onPress={() => ed.shiftLine(1)} /> : null}
          {canIndent(b) && b?.ind ? <Tool icon="left" label="Outdent" onPress={() => ed.shiftLine(-1)} /> : null}
          <Tool icon="photo" label="Add photo" onPress={() => ed.addPhoto(false)} />
          {more}
          <Tool testID="note-select" icon="checkCircle" label="Select lines" onPress={ed.startPicking} />
        </ScrollView>
        {end}
      </View>
    </>
  );
}

export function Tool({ icon, label, onPress, active, tint, glyph, swatch, testID }: { icon: IconName; label: string; onPress: () => void; active?: boolean; tint?: string; glyph?: string; swatch?: string; testID?: string }) {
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
                <TextInput key={ci} value={r[ci] || ""} onChangeText={(v) => set(ri, ci, v)} multiline scrollEnabled={false}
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
