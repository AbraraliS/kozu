// A note: the writing page (features/notes), how it looks, labels, folder, reminder, lock, versions, PDF and Kozu AI.
// Saves as you type and before Kozu locks. A locked note asks for the fingerprint first.
import * as Print from "expo-print";
import { router, useLocalSearchParams } from "expo-router";
import * as Sharing from "expo-sharing";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFill } from "../../lib/fillai";
import { BackHandler, Keyboard, Pressable, ScrollView, Share, TextInput, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { suggestLinks } from "../../lib/notelinks";
import { NoteAI } from "../../features/notes/NoteAI";
import { NoteReminder, reminderText } from "../../features/notes/NoteReminder";
import { StylePanel } from "../../features/notes/StylePanel";
import { Tool, Writer, type WriterRef } from "../../features/notes/Writer";
import { verifyUser } from "../../lib/biometric";
import { jpegBase64, pickImage } from "../../lib/capture";
import { friendlyError } from "../../lib/errors";
import { useNotes, useSettings, type Note } from "../../lib/hooks";
import { noteHtml } from "../../lib/notehtml";
import { noteLook, TINTS, tintOfColor } from "../../lib/notelook";
import { allFolders, allLabels, backlinks, filesIn, findNote, fromTemplate, isBlank, linksIn, noteToMarkdown, progress, words, type Block } from "../../lib/notes";
import { keepVersion, type NoteVersions } from "../../lib/notever";
import type { PageState } from "../../lib/pagebridge";
import { away, getVaultKey, loadPhoto, newRecId, onBeforeLock, savePhoto, useVault } from "../../lib/vault";
import { Glass } from "../../ui/Glass";
import { Icon, type IconName } from "../../ui/Icon";
import { Button, Chip, IconButton, Press, T, haptic } from "../../ui/kit";
import { Page } from "../../ui/Page";
import { openMenu } from "../../ui/menu";
import { toast } from "../../ui/toast";
import { font, radius, space, useTheme } from "../../ui/theme";

const EMOJI = ["📝", "✅", "💡", "🏠", "💼", "🛒", "✈️", "🍳", "📚", "💰", "❤️", "🎂", "🏋️", "🎵", "🌱", "⭐"];
type Meta = Pick<Note, "color" | "style" | "pinned" | "labels" | "archived" | "folder" | "cover" | "emoji" | "locked" | "remindAt">;
const metaOf = (n?: Partial<Note>): Meta => ({ color: n?.color, style: n?.style, pinned: n?.pinned, labels: n?.labels, archived: n?.archived, folder: n?.folder, cover: n?.cover, emoji: n?.emoji, locked: n?.locked, remindAt: n?.remindAt });
type Panel = null | "style" | "labels" | "more" | "ai" | "find" | "cover" | "remind";

export default function NoteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const locked = useVault((s) => !!(id !== "new" && (s.data.note[id] as Note | undefined)?.locked));
  // Asked once per visit; a note locked while it is open stays open until you leave it.
  const [open, setOpen] = useState(!locked);
  const ask = async () => { if (await verifyUser("Open this note")) setOpen(true); };
  useEffect(() => { if (!open) void ask(); }, []);
  if (open) return <NoteEditor key={id} />;
  return (
    <Page>
      <LockedNote onOpen={ask} />
    </Page>
  );
}

function LockedNote({ onOpen }: { onOpen: () => void }) {
  const insets = useSafeAreaInsets();
  const t = useTheme();
  return (
    <View testID="note-locked" style={{ flex: 1, paddingTop: insets.top + 8, paddingHorizontal: space.l }}>
      <IconButton icon="back" label="Back" onPress={() => router.back()} />
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 14, paddingBottom: 80 }}>
        <Icon name="lock" size={40} color={t.label2} />
        <T v="headline">This note is locked</T>
        <Button title="Open" icon="fingerprint" onPress={onOpen} />
      </View>
    </View>
  );
}

function NoteEditor() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id, tpl, folder, own, start } = useLocalSearchParams<{ id: string; tpl?: string; folder?: string; own?: string; start?: string }>();
  const settings = useSettings();
  const notes = useNotes();
  // What the note was when it opened; the page and `cur` hold it from here on.
  const first = useMemo(() => {
    const data = useVault.getState().data.note as Record<string, Note>;
    if (id !== "new" && data[id]) return data[id] as Partial<Note>;
    if (own && data[own]?.tpl) { const { title, blocks, style, cover, emoji, labels } = data[own]; return { title, blocks, style, cover, emoji, labels } as Partial<Note>; }
    const words = useFill.getState().take("note")?.form as { title?: string; remindAt?: number } | undefined; // "remind me to..." from Today
    return { ...fromTemplate(tpl || "blank"), folder: folder || undefined, ...(words ? { title: words.title || "", remindAt: words.remindAt } : {}) } as Partial<Note>;
  }, []);
  const isNew = !first.id;
  const [title, setTitle] = useState(first.title || "");
  const [meta, setMetaState] = useState<Meta>(() => metaOf(first));
  const cur = useRef({ title: first.title || "", blocks: (first.blocks?.length ? first.blocks : [{ k: "t", text: "" }]) as Block[], meta: metaOf(first) });
  // Typing only touches the ref; what is drawn around the page (counts, links) follows a moment later.
  const [blocks, setBlocks] = useState(cur.current.blocks);
  const drawTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const page = useRef<WriterRef>(null);
  const [state, setState] = useState<PageState | null>(null);
  const begun = useRef(!start);
  const [panel, setPanel] = useState<Panel>(null);
  useEffect(() => {
    if (!panel) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { setPanel(null); return true; });
    return () => sub.remove();
  }, [panel]);

  // ---- Saving ----
  // The id is fixed from the start, so typing and locking at the same moment cannot make two notes.
  const [nid] = useState(() => first.id || newRecId());
  const exists = () => !!useVault.getState().data.note[nid];
  const session = useRef(getVaultKey()).current;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dirty = useRef(false);
  const deleting = useRef(false);
  const writes = useRef(Promise.resolve());
  const last = useRef({ title: cur.current.title, blocks: cur.current.blocks, at: first.updatedAt || 0 });
  const versionAt = useRef(0);
  const record = () => {
    const { title: ti, blocks: b, meta: m } = cur.current;
    // Everything else the record holds (fields a newer Kozu added) is kept as it is.
    const now = useVault.getState().data.note[nid];
    return { ...(now || {}), ...m, id: nid, title: ti, blocks: b } as any;
  };
  const nothing = () => !exists() && !cur.current.title.trim() && isBlank(cur.current.blocks) && !cur.current.meta.cover;
  const versions = () => Object.values(useVault.getState().data.notever).find((v) => v.note === nid) as (NoteVersions & { id: string }) | undefined;
  /** The note as it was before this visit's first change, then again every ten minutes of writing. */
  const keep = async () => {
    const was = last.current;
    last.current = { title: cur.current.title, blocks: cur.current.blocks, at: Date.now() };
    if (!was.at || Date.now() - versionAt.current < 10 * 60_000) return;
    const have = versions();
    const list = keepVersion(have?.list, was, cur.current, Date.now(), true);
    if (!list) return;
    versionAt.current = Date.now();
    await useVault.getState().put("notever", { ...(have || {}), note: nid, list } as any);
  };
  const flush = () => {
    clearTimeout(timer.current);
    if (!dirty.current) return writes.current;
    dirty.current = false;
    writes.current = writes.current.then(async () => {
      if (deleting.current || nothing() || !session || getVaultKey() !== session) return;
      await useVault.getState().put("note", record());
      await keep();
    }).catch(() => { dirty.current = true; toast("Could not save this note.", { error: true }); });
    return writes.current;
  };
  const touch = () => { dirty.current = true; clearTimeout(timer.current); timer.current = setTimeout(flush, 400); };
  const setMeta = (patch: Partial<Meta>) => { cur.current.meta = { ...cur.current.meta, ...patch }; setMetaState(cur.current.meta); touch(); };
  const changeTitle = (s: string) => { cur.current.title = s; setTitle(s); touch(); };
  const changeBlocks = (b: Block[]) => {
    cur.current.blocks = b;
    touch();
    clearTimeout(drawTimer.current);
    drawTimer.current = setTimeout(() => setBlocks(b), 350);
  };
  useEffect(() => {
    // Kozu locks the moment you leave: the last typing is stored first (put encrypts before its first await).
    const off = onBeforeLock(() => {
      if (!dirty.current || deleting.current || nothing()) return;
      dirty.current = false;
      void useVault.getState().put("note", record()).catch(() => {});
    });
    const opened = filesIn(cur.current.blocks);
    return () => {
      off();
      clearTimeout(drawTimer.current);
      void flush()?.then(() => {
        // Pictures and voice notes taken out during this visit wait in the recycle bin.
        if (deleting.current || !exists() || getVaultKey() !== session) return;
        const left = new Set(filesIn(cur.current.blocks));
        const gone = opened.filter((f) => !left.has(f));
        for (const f of gone) {
          const at = (first.blocks || []).findIndex((b) => b.text === f || b.au === f);
          void useVault.getState().binPhoto(f, "note", nid, Math.max(0, at), first.blocks?.[at]).catch(() => {});
        }
      });
    };
  }, []);

  // ---- Around the page ----
  const look = useMemo(() => noteLook({ style: meta.style, color: meta.color }, settings.noteStyle, t.dark, t.bg), [meta.style, meta.color, settings.noteStyle, t]);
  const others = useMemo(() => notes.filter((n) => n.id !== nid), [notes, nid]);
  const p = useMemo(() => progress(blocks), [blocks]);
  const count = useMemo(() => words({ title, blocks }), [title, blocks]);
  const around = useMemo(() => {
    const out = linksIn(blocks).map((l) => { const n = findNote(others as any, l) as Note | undefined; return n ? { label: l, id: n.id } : { label: `${l} (new)`, title: l }; });
    const back = title.trim() ? backlinks(notes as any, { id: nid, title }).map((n: any) => ({ label: n.title || "Untitled", id: n.id })) : [];
    return {
      labels: [...(meta.folder ? [`▸ ${meta.folder}`] : []), ...(meta.labels || [])], emoji: meta.emoji,
      info: [meta.remindAt && meta.remindAt > Date.now() ? reminderText(meta.remindAt) : "", p.total ? `${p.done}/${p.total} done` : "", `${count} words`].filter(Boolean).join(" · "),
      titles: others.map((n) => n.title).filter(Boolean),
      links: [...(out.length ? [{ name: "Links", items: out }] : []), ...(back.length ? [{ name: "Linked from", items: back }] : [])],
    };
  }, [blocks, title, meta, others, notes, nid, p, count]);
  const goNote = async (to: { id?: string; title?: string }) => {
    await flush();
    const n = to.id ? { id: to.id } : (findNote(others as any, to.title || "") as Note | undefined) || (await useVault.getState().put("note", { title: to.title || "", blocks: [{ k: "t", text: "" }] } as any));
    router.push({ pathname: "/note/[id]", params: { id: n.id! } });
  };

  const [findQ, setFindQ] = useState("");
  const [hit, setHit] = useState(0);
  const [found, setFound] = useState(0);
  const find = (q: string, n: number) => { const k = found ? ((n % found) + found) % found : 0; setHit(k); page.current?.cmd("find", q, k); };
  const closePanel = () => { if (panel === "find") page.current?.cmd("find", ""); setPanel(null); };

  const pdf = async () => {
    try {
      const { title: ti, blocks: b } = cur.current;
      const pics = Object.fromEntries(await Promise.all(filesIn(b).map(async (f) => [f, await loadPhoto(f).catch(() => null)] as const)));
      const { uri } = await Print.printToFileAsync({ html: noteHtml({ title: ti, blocks: b }, pics) });
      await away(() => Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: ti || "Note", UTI: "com.adobe.pdf" }));
    } catch (e) { toast(friendlyError(e, "Could not make the PDF"), { error: true }); }
  };
  const del = async () => {
    deleting.current = true;
    clearTimeout(timer.current);
    await writes.current;
    if (exists()) {
      const copy = record();
      await useVault.getState().remove("note", nid);
      toast("Note deleted", { action: { label: "Undo", run: () => useVault.getState().put("note", copy) } });
    }
    router.back();
  };
  const setCover = async () => {
    try { const uri = await pickImage(); if (uri) setMeta({ cover: await savePhoto(await jpegBase64(uri, 1400)) }); }
    catch (e) { toast(friendlyError(e, "Could not add the photo"), { error: true }); }
  };

  const labels = meta.labels || [];
  const known = useMemo(() => [...new Set([...labels, ...allLabels(notes)])], [notes, meta.labels]);
  const folders = useMemo(() => [...new Set([...(meta.folder ? [meta.folder] : []), ...allFolders(notes)])], [notes, meta.folder]);
  const needSaved = async (run: () => void) => { await flush(); if (exists()) run(); else toast("Write something first"); };
  const row = (icon: IconName, label: string, run: () => void, extra: { testID?: string; danger?: boolean } = {}) => <MenuRow icon={icon} label={label} onPress={() => { setPanel(null); run(); }} {...extra} />;
  // Keyboard.dismiss only knows the app's own fields, not the writing page.
  const hideKeys = () => { Keyboard.dismiss(); page.current?.cmd("blur"); };
  const go = (to: Panel) => () => setPanel(to);

  const body = panel === "find" ? (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Field testID="note-find" autoFocus value={findQ} onChangeText={(s) => { setFindQ(s); setHit(0); page.current?.cmd("find", s, 0); }} placeholder="Find in note" returnKeyType="search" onSubmitEditing={() => find(findQ, hit + 1)} />
      <T v="caption" c="label2" num>{findQ.trim() ? `${found ? hit + 1 : 0}/${found}` : ""}</T>
      <IconButton icon="left" label="Previous" size={44} bg="transparent" onPress={() => find(findQ, hit - 1)} />
      <IconButton icon="right" label="Next" size={44} bg="transparent" onPress={() => find(findQ, hit + 1)} />
    </View>
  ) : panel === "style" ? (
    <StylePanel style={meta.style || (meta.color ? { ...settings.noteStyle, tint: tintOfColor(meta.color) } : settings.noteStyle) || {}}
      // Older Kozu versions know only one plain colour, so that is kept beside the full look.
      onChange={(s) => setMeta({ style: s, color: s?.tint ? TINTS.find((x) => x.id === s.tint)?.light || "" : "" })} />
  ) : panel === "labels" ? (
    <View style={{ gap: 12 }}>
      <PickOrAdd title="Labels" items={known} on={labels} placeholder="New label" onToggle={(l) => setMeta({ labels: labels.includes(l) ? labels.filter((x) => x !== l) : [...labels, l] })} />
      <PickOrAdd title="Folder" items={folders} on={meta.folder ? [meta.folder] : []} placeholder="New folder" icon="folder" onToggle={(f) => setMeta({ folder: meta.folder === f ? undefined : f })} />
    </View>
  ) : panel === "cover" ? (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Chip testID="cover-pick" icon="photo" label={meta.cover ? "Change cover" : "Add cover"} onPress={setCover} />
        {meta.cover ? <Chip icon="close" label="Remove cover" onPress={() => setMeta({ cover: undefined })} /> : null}
        {meta.emoji ? <Chip icon="close" label="Remove icon" onPress={() => setMeta({ emoji: undefined })} /> : null}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {EMOJI.map((e) => <Press key={e} accessibilityRole="button" accessibilityLabel={`Icon ${e}`} onPress={() => { haptic.tap(); setMeta({ emoji: meta.emoji === e ? undefined : e }); }}
          style={{ width: "12.5%", height: 46, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: meta.emoji === e ? t.accentSoft : "transparent" }}><T style={{ fontSize: 24, lineHeight: 32 }}>{e}</T></Press>)}
      </View>
    </View>
  ) : panel === "remind" ? (
    <NoteReminder value={meta.remindAt} onChange={(at) => { setMeta({ remindAt: at }); setPanel(null); }} />
  ) : panel === "ai" ? (
    <NoteAI title={title} blocks={() => cur.current.blocks} sel={state?.sel} onClose={() => setPanel(null)}
      onTitle={(s) => { changeTitle(s); page.current?.setTitle(s); }}
      links={() => suggestLinks({ id: nid, title: cur.current.title, blocks: cur.current.blocks, labels }, notes as any)}
      onLabels={(l) => setMeta({ labels: [...new Set([...labels, ...l])] })}
      onAdd={(b) => page.current?.cmd("replace", [...cur.current.blocks, ...b])}
      onReplace={(b, sel) => {
        if (sel) return page.current?.cmd("replaceSel", b);
        let next = b;
        // A heading that repeats the title becomes the title, not a line. Pictures and voice notes stay.
        if (next[0].k === "h" && (!title || next[0].text.toLowerCase() === title.toLowerCase())) { changeTitle(next[0].text); page.current?.setTitle(next[0].text); next = next.slice(1); }
        page.current?.cmd("replace", [...next, ...cur.current.blocks.filter((x) => x.k === "p" || x.au)]);
      }} />
  ) : (
    <ScrollView style={{ maxHeight: 440 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: "row", gap: 6, marginBottom: 8 }}>
        <Big testID="note-remind" icon="bell" label="Remind" on={!!meta.remindAt} onPress={go("remind")} />
        <Big testID="note-labels" icon="folder" label="Folder" on={!!meta.folder || !!labels.length} onPress={go("labels")} />
        <Big testID="note-style" icon="star" label="Look" onPress={go("style")} />
        <Big testID="note-lock" icon={meta.locked ? "fingerprint" : "lock"} label={meta.locked ? "Unlock" : "Lock"} on={!!meta.locked} onPress={() => { setPanel(null); setMeta({ locked: !meta.locked || undefined }); toast(meta.locked ? "Lock removed" : "Locked. Kept out of search, Kozu AI and the web."); }} />
      </View>
      <MenuRow testID="note-sharerow" icon="share" label="Share" onPress={() => { setPanel(null); openMenu({ title: "Share", items: [
        { label: "As text", icon: "share", onPress: () => { void away(() => Share.share({ message: noteToMarkdown(cur.current) })).catch(() => {}); } },
        { label: "As PDF", icon: "pdf", testID: "note-pdf", onPress: () => void pdf() },
        { label: "As a private link", icon: "link", testID: "note-share", onPress: () => void needSaved(() => router.push({ pathname: "/note-share", params: { id: nid } })) },
      ] }); }} />
      <MenuRow testID="note-findrow" icon="find" label="Find in note" onPress={go("find")} />
      <MenuRow testID="note-cover" icon="photo" label="Cover and icon" onPress={go("cover")} />
      {row("history", "Earlier versions", () => needSaved(() => router.push({ pathname: "/note-versions", params: { id: nid } })), { testID: "note-versions" })}
      {row("copy", "Save as template", async () => { const { title: ti, blocks: b, meta: m } = cur.current; await useVault.getState().put("note", { title: ti || "My template", blocks: b.map((x) => (x.k === "c" ? { ...x, done: false } : x)), style: m.style, emoji: m.emoji, cover: m.cover, labels: m.labels, tpl: true } as any); toast("Saved. Find it under Notes › More › Templates."); }, { testID: "note-template" })}
      {row("box", meta.archived ? "Move out of archive" : "Archive", () => { setMeta({ archived: !meta.archived }); toast(meta.archived ? "Back in notes" : "Archived"); })}
      <MenuRow testID="note-delete" icon="trash" label="Delete" danger onPress={del} />
    </ScrollView>
  );

  return (
    <View testID="note-editor" style={{ flex: 1, backgroundColor: look.bg }}>
      <Writer ref={page} title={cur.current.title} blocks={cur.current.blocks} look={look} around={around} cover={meta.cover}
        focus={isNew && !start ? (first.title ? "end" : "title") : undefined} placeholder="Start writing"
        onTitle={changeTitle} onBlocks={changeBlocks} onState={(s) => {
          setState(s);
          // "Photo", "Voice" or "Draw" on the Notes page: that tool opens once the page is ready.
          if (begun.current) return;
          begun.current = true;
          if (start === "photo") page.current?.photo(); else if (start === "voice") page.current?.voice(); else if (start === "draw") page.current?.draw();
        }}
        onEvent={(m) => {
          if (m.t === "link") void goNote({ title: m.title });
          else if (m.t === "go") void goNote(m);
          else if (m.t === "labels") { hideKeys(); setPanel("labels"); }
          else if (m.t === "cover") { hideKeys(); setPanel("cover"); }
          else if (m.t === "found") setFound(m.n);
        }}
        header={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.l, paddingBottom: 8 }}>
            <IconButton icon="back" label="Back" size={44} onPress={() => router.back()} />
            <View style={{ flex: 1 }} />
            {meta.locked ? <Icon name="lock" size={18} color={look.label2} /> : null}
            <IconButton testID="note-pin" icon="pin" label={meta.pinned ? "Unpin" : "Pin"} size={44} tint={meta.pinned ? t.accent : undefined} onPress={() => { haptic.tap(); setMeta({ pinned: !meta.pinned }); }} />
            <IconButton testID="note-more" icon="more" label="More" size={44} onPress={() => { hideKeys(); if (panel) closePanel(); else setPanel("more"); }} />
          </View>
        }
        end={meta.locked ? null : <Tool testID="note-ai" icon="ask" label="Kozu AI" tint={t.accent} onPress={() => { haptic.tap(); setPanel(panel === "ai" ? null : "ai"); }} />}
        panel={panel ? (
          <>
            {/* Any touch outside an open panel closes it. Find leaves the page free to scroll. */}
            {panel === "find" ? null : <Pressable testID="panel-close" accessibilityLabel="Close" onPress={closePanel} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />}
            <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(100)} style={{ marginHorizontal: space.m, marginBottom: 8 }}>
              <Glass radius={radius.l} style={{ padding: space.m }}>{body}</Glass>
            </Animated.View>
          </>
        ) : null} />
    </View>
  );
}

function Field(props: React.ComponentProps<typeof TextInput>) {
  const t = useTheme();
  return <TextInput placeholderTextColor={t.label3} {...props} style={{ flex: 1, height: 44, borderRadius: 22, backgroundColor: t.fill, paddingHorizontal: 14, color: t.label, fontFamily: font.regular, fontSize: 16 }} />;
}

function PickOrAdd({ title, items, on, placeholder, icon, onToggle }: { title: string; items: string[]; on: string[]; placeholder: string; icon?: IconName; onToggle: (s: string) => void }) {
  const [text, setText] = useState("");
  return (
    <View style={{ gap: 8 }}>
      <T v="caption" c="label2">{title}</T>
      {items.length ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{items.map((l) => <Chip key={l} icon={icon} label={l} active={on.includes(l)} onPress={() => onToggle(l)} />)}</View> : null}
      <View style={{ flexDirection: "row" }}>
        <Field testID={`add-${title.toLowerCase()}`} value={text} onChangeText={setText} placeholder={placeholder} returnKeyType="done" onSubmitEditing={() => { const l = text.trim().slice(0, 60); if (l && !on.includes(l)) onToggle(l); setText(""); }} />
      </View>
    </View>
  );
}

function Big({ icon, label, onPress, on, testID }: { icon: IconName; label: string; onPress: () => void; on?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={() => { haptic.tap(); onPress(); }} accessibilityRole="button" accessibilityState={{ selected: !!on }} scaleTo={0.95} style={{ flex: 1, minHeight: 68, borderRadius: 18, alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: on ? t.accentSoft : t.fill }}>
      <Icon name={icon} size={22} color={on ? t.accent : t.label} />
      <T v="caption" c={on ? "accent" : "label"} lines={1}>{label}</T>
    </Press>
  );
}

function MenuRow({ icon, label, onPress, danger, testID }: { icon: IconName; label: string; onPress: () => void; danger?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <Press testID={testID} onPress={onPress} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 12, height: 46, paddingHorizontal: 6, borderRadius: radius.m }}>
      <Icon name={icon} size={20} color={danger ? t.red : t.label2} />
      <T v="callout" c={danger ? "red" : "label"}>{label}</T>
    </Press>
  );
}
