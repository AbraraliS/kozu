// Notes: a staggered grid or a list, folders and labels, archive, search, sorting, choosing several, and import.
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { Image } from "expo-image";
import { router } from "expo-router";
import { memo, useEffect, useMemo, useState } from "react";
import { BackHandler, Share, TextInput, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { friendlyError } from "../../lib/errors";
import { saveSettings, useNotes, useSettings, type Note } from "../../lib/hooks";
import { iconFor, noteIcon } from "../../lib/noteicon";
import { noteLook } from "../../lib/notelook";
import { allFolders, allLabels, importNote, masonry, matches, noteToMarkdown, progress, sortNotes, type NoteSort } from "../../lib/notes";
import { usePullRefresh } from "../../lib/refresh";
import { away, loadPhoto, useVault } from "../../lib/vault";
import { Icon } from "../../ui/Icon";
import { CheckMark, Progress, Tiles } from "../../ui/glassy";
import { Button, Chip, Empty, IconButton, Press, T, haptic, Segmented } from "../../ui/kit";
import { DiaryFeed } from "../DiaryFeed";
import { useNotesView } from "../../lib/tabs";
import { openMenu } from "../../ui/menu";
import { Screen } from "../../ui/Screen";
import { DarkCtx, font, radius, space, useTheme } from "../../ui/theme";
import { toast } from "../../ui/toast";

const ARCHIVE = "\u0000archive";
const SORTS: [NoteSort, string][] = [["edited", "Last edited"], ["created", "Newest"], ["title", "Title"]];
const PAGE = 60;
const save = (n: Note, patch: Partial<Note>) => useVault.getState().put("note", { ...n, ...patch } as any);
/** Delete one or several, with one Undo for all of them. */
async function removeNotes(list: Note[]) {
  for (const n of list) await useVault.getState().remove("note", n.id);
  toast(list.length === 1 ? "Note deleted" : `${list.length} notes deleted`, { action: { label: "Undo", run: async () => { for (const n of list) await useVault.getState().put("note", n as any); } } });
}
const pickFolder = (list: Note[], folders: string[], done?: () => void) => openMenu({ title: "Move to folder", items: [
  ...folders.map((f) => ({ label: f, icon: "folder" as const, onPress: async () => { for (const n of list) await save(n, { folder: f }); haptic.success(); done?.(); } })),
  { label: "No folder", icon: "close" as const, onPress: async () => { for (const n of list) await save(n, { folder: undefined }); done?.(); } },
] });

async function importFiles(folder?: string) {
  try {
    const r = await away(() => DocumentPicker.getDocumentAsync({ type: ["text/markdown", "text/plain", "text/x-markdown", "application/octet-stream"], multiple: true, copyToCacheDirectory: true }));
    if (r.canceled) return;
    let made = 0, skipped = 0;
    for (const a of r.assets) {
      const f = new File(a.uri);
      try {
        const text = (a.size ?? f.size ?? 0) > 1_000_000 ? "\u0000" : await f.text();
        if (text.includes("\u0000") || !text.trim()) { skipped++; continue; } // not text, too big or empty
        await useVault.getState().put("note", { ...importNote(a.name, text), folder } as any);
        made++;
      } finally { try { f.delete(); } catch { /* the cache is cleared by the system */ } }
    }
    haptic.success();
    toast(`${made} added${skipped ? `, ${skipped} skipped (not text, empty or over 1 MB)` : ""}`);
  } catch (e) { toast(friendlyError(e, "Could not read that file"), { error: true }); }
}

export default function Notes() {
  const pull = usePullRefresh();
  const t = useTheme();
  const notes = useNotes();
  const settings = useSettings();
  const [q, setQ] = useState("");
  const [label, setLabel] = useState<string | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const labels = useMemo(() => allLabels(notes), [notes]);
  const folders = useMemo(() => allFolders(notes), [notes]);
  const view = useNotesView((s) => s.view);
  const hasArchive = notes.some((n) => n.archived);
  const sort = settings.noteSort || "edited";
  const listView = settings.noteView === "list";
  const list = useMemo(() => sortNotes(notes, label === ARCHIVE, sort)
    .filter((n) => (!folder || n.folder?.trim() === folder) && (label && label !== ARCHIVE ? n.labels?.includes(label) : true) && matches(n, q)), [notes, q, label, folder, sort]);
  const cols = useMemo(() => (listView ? [list.slice(0, limit)] : masonry(list.slice(0, limit))), [list, listView, limit]);
  useEffect(() => { setLimit(PAGE); }, [q, label, folder]);
  useEffect(() => {
    if (!picked) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { setPicked(null); return true; });
    return () => sub.remove();
  }, [!!picked]);
  const chosen = picked ? notes.filter((n) => picked.includes(n.id)) : [];
  const toggle = (id: string) => { haptic.tap(); setPicked((p) => (p ? (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]) : [id])); };
  const more = () => openMenu({ title: "Notes", items: [
    ...SORTS.map(([k, name]) => ({ label: name, icon: (sort === k ? "check" : "sort") as "check" | "sort", testID: `sort-${k}`, onPress: () => void saveSettings({ noteSort: k }) })),
    { label: listView ? "Show as grid" : "Show as list", icon: listView ? "grid" : "rows", testID: "notes-view", onPress: () => void saveSettings({ noteView: listView ? "grid" : "list" }) },
    { label: "Templates", icon: "copy", onPress: () => router.push({ pathname: "/note-new", params: folder ? { folder } : {} }) },
    { label: "Select notes", icon: "checkCircle", testID: "notes-select", onPress: () => setPicked([]) },
    { label: "Import text or Markdown", icon: "file", testID: "notes-import", onPress: () => void importFiles(folder || undefined) },
  ] });
  const act = (run: (list: Note[]) => Promise<unknown> | void) => async () => { if (!chosen.length) return; const l = chosen; setPicked(null); await run(l); };
  return (
    <Screen topButtons={2} testID="notes" title={view === "diary" ? "Diary" : "Notes"} {...pull}>
      <Segmented value={view} options={[["notes", "Notes"], ["diary", "Diary"]]} onChange={(v) => useNotesView.getState().set(v)} />
      {view === "diary" ? <DiaryFeed /> : <View style={{ marginTop: space.m }}>
      <Tiles style={{ marginBottom: space.m }} items={([["checklist", "List", { tpl: "check" }], ["photo", "Photo", { start: "photo" }], ["mic", "Voice", { start: "voice" }], ["draw", "Draw", { start: "draw" }]] as const).map(([icon, label, p]) => ({
        testID: `quick-${label.toLowerCase()}`, icon, label, hint: `New note: ${label}`, onPress: () => router.push({ pathname: "/note/[id]", params: { id: "new", ...p, ...(folder ? { folder } : {}) } }) }))} />
      {notes.length ? (
        <>
          {picked ? (
            <View testID="pick-bar" style={{ flexDirection: "row", alignItems: "center", height: 48, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 4 }}>
              <IconButton icon="close" label="Done" size={44} bg="transparent" onPress={() => setPicked(null)} />
              <T v="headline" num style={{ flex: 1 }}>{picked.length}</T>
              <IconButton testID="pick-pin" icon="pin" label="Pin" size={44} bg="transparent" onPress={act(async (l) => { const on = l.some((n) => !n.pinned); for (const n of l) await save(n, { pinned: on }); })} />
              {folders.length ? <IconButton testID="pick-folder" icon="folder" label="Move to folder" size={44} bg="transparent" onPress={() => { if (chosen.length) pickFolder(chosen, folders, () => setPicked(null)); }} /> : null}
              <IconButton testID="pick-archive" icon="box" label={label === ARCHIVE ? "Move out of archive" : "Archive"} size={44} bg="transparent" onPress={act(async (l) => { for (const n of l) await save(n, { archived: label !== ARCHIVE }); toast(label === ARCHIVE ? "Back in notes" : "Archived"); })} />
              <IconButton testID="pick-delete" icon="trash" label="Delete" size={44} bg="transparent" tint={t.red} onPress={act(removeNotes)} />
            </View>
          ) : (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, height: 48, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 12 }}>
                <Icon name="search" size={18} color={t.label2} />
                <TextInput testID="notes-search" value={q} onChangeText={setQ} placeholder="Search notes" placeholderTextColor={t.label3} style={{ flex: 1, color: t.label, fontFamily: font.regular, fontSize: 17, padding: 0 }} />
                {q ? <Press accessibilityLabel="Clear" onPress={() => setQ("")} hitSlop={14}><Icon name="close" size={16} color={t.label3} /></Press> : null}
              </View>
              <IconButton testID="notes-more" icon="more" label="Sort, view and import" size={48} onPress={more} />
            </View>
          )}
          {folders.length || labels.length || hasArchive ? (
            <Strip>
              <Chip label="All" active={!label && !folder} onPress={() => { setLabel(null); setFolder(null); }} />
              {folders.map((f) => <Chip key={`f${f}`} testID={`folder-${f}`} icon={iconFor(f) || "folder"} label={f} active={folder === f} onPress={() => { setLabel(null); setFolder(folder === f ? null : f); }} />)}
              {labels.map((l) => <Chip key={`l${l}`} icon={iconFor(l) || "tag"} label={l} active={label === l} onPress={() => { setFolder(null); setLabel(label === l ? null : l); }} />)}
              {hasArchive ? <Chip label="Archive" icon="box" active={label === ARCHIVE} onPress={() => { setFolder(null); setLabel(label === ARCHIVE ? null : ARCHIVE); }} /> : null}
            </Strip>
          ) : null}
          <View style={{ flexDirection: "row", gap: 10, marginTop: space.l, alignItems: "flex-start" }}>
            {cols.map((col, c) => (
              <View key={c} style={{ flex: 1, gap: 10 }}>
                {col.map((n) => <NoteCard key={n.id} n={n} wide={listView} all={settings.noteStyle} on={picked ? picked.includes(n.id) : null} onPick={toggle} folders={folders} />)}
              </View>
            ))}
          </View>
          {list.length > limit ? <Button kind="secondary" title="Show more" onPress={() => setLimit(limit + PAGE)} style={{ marginTop: space.l }} /> : null}
          {!list.length ? <T v="sub" c="label2" center style={{ marginTop: space.xxl }}>{q ? "No note has that." : "Nothing here yet."}</T> : null}
        </>
      ) : (
        <Empty icon="notes" title="No notes yet" action="Write a note" onAction={() => router.push("/note/new")} />
      )}
      </View>}
    </Screen>
  );
}

function Strip({ children }: { children: React.ReactNode }) {
  return <Animated.ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l, marginTop: space.m }} contentContainerStyle={{ paddingHorizontal: space.l, gap: 8 }}>{children}</Animated.ScrollView>;
}

type CardProps = { n: Note; wide: boolean; all: Note["style"]; on: boolean | null; onPick: (id: string) => void; folders: string[] };
// Redraw a card only when its note, or how it is shown, changes.
const NoteCard = memo(NoteCardImpl, (a: CardProps, b: CardProps) => a.n === b.n && a.wide === b.wide && a.all === b.all && a.on === b.on && a.folders === b.folders);
function NoteCardImpl({ n, wide, all, on, onPick, folders }: CardProps) {
  const page = useTheme();
  // A card takes the note's own colour; the default look for all notes stays inside the notes.
  const look = noteLook(n.style?.tint || n.color ? n : {}, undefined, page.dark, page.solid);
  const plain = !n.style?.tint && !n.color && !n.style?.photo;
  const photoId = n.locked ? undefined : n.cover || n.blocks.find((b) => b.k === "p")?.text;
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => { let live = true; if (photoId) loadPhoto(photoId).then((u) => { if (live) setPhoto(u); }).catch(() => {}); else setPhoto(null); return () => { live = false; }; }, [photoId]);
  const p = progress(n.locked ? [] : n.blocks);
  const preview = n.locked ? [] : n.blocks.filter((b) => b.k !== "p" && b.k !== "tb" && b.text.trim() && !(b.k === "c" && b.done)).slice(0, wide ? 2 : 6);
  const voice = !n.locked && n.blocks.some((b) => b.au);
  const menu = () => openMenu({ title: n.title || "Note", items: [
    { label: "Select", icon: "checkCircle", onPress: () => onPick(n.id) },
    { label: n.pinned ? "Unpin" : "Pin", icon: "pin", onPress: () => void save(n, { pinned: !n.pinned }) },
    ...(folders.length ? [{ label: "Move to folder", icon: "folder" as const, onPress: () => pickFolder([n], folders) }] : []),
    ...(n.locked ? [] : [{ label: "Share", icon: "share" as const, onPress: () => { void away(() => Share.share({ message: noteToMarkdown(n) })).catch(() => {}); } }]),
    { label: n.archived ? "Move out of archive" : "Archive", icon: "box", onPress: () => void save(n, { archived: !n.archived }) },
    { label: "Delete", icon: "trash", danger: true, onPress: () => void removeNotes([n]) },
  ] });
  return (
    <DarkCtx.Provider value={look.dark}>
      <Animated.View entering={FadeIn.duration(160)}>
        <Press testID={`note-${n.title}`} accessibilityRole="button" accessibilityLabel={`${n.title || "Untitled"}${n.locked ? ", locked" : ""}`} accessibilityState={on === null ? undefined : { selected: on }} scaleTo={0.97}
          onPress={() => (on === null ? router.push({ pathname: "/note/[id]", params: { id: n.id } }) : onPick(n.id))} onLongPress={() => (on === null ? menu() : onPick(n.id))}
          style={[{ borderRadius: radius.l, backgroundColor: plain ? page.surface : look.bg, overflow: "hidden", borderWidth: 2, borderColor: on ? page.accent : "transparent", boxShadow: page.rim },
            wide && { flexDirection: "row", alignItems: "center" }]}>
          {photo ? <Image source={{ uri: photo }} style={wide ? { width: 84, height: 84 } : { width: "100%", aspectRatio: 4 / 3 }} contentFit="cover" transition={150} /> : null}
          <CardText n={n} preview={preview} p={p} voice={voice} on={on} wide={wide} />
        </Press>
      </Animated.View>
    </DarkCtx.Provider>
  );
}

function CardText({ n, preview, p, voice, on, wide }: { n: Note; preview: Note["blocks"]; p: { done: number; total: number }; voice: boolean; on: boolean | null; wide: boolean }) {
  const t = useTheme();
  const about = noteIcon(n);
  /** Done straight from the card, with a way back. */
  const tick = (b: Note["blocks"][number]) => {
    haptic.success();
    void save(n, { blocks: n.blocks.map((x) => (x === b ? { ...x, done: true } : x)) });
    toast("Done", { action: { label: "Undo", run: () => save(n, { blocks: n.blocks }) } });
  };
  const soon = !!n.remindAt && n.remindAt > Date.now();
  return (
    <View style={[{ padding: 14, gap: 6 }, wide && { flex: 1 }]}>
      <View style={{ flexDirection: "row", gap: 6, alignItems: "flex-start" }}>
        {n.emoji ? <T style={{ fontSize: 18, lineHeight: 24 }}>{n.emoji}</T> : about && n.title ? <Icon name={about} size={18} color={t.accent} weight="duotone" style={{ marginTop: 3 }} /> : null}
        {n.title || n.locked ? <T v="headline" lines={2} style={{ flex: 1 }}>{n.title || "Locked note"}</T> : <View style={{ flex: 1 }} />}
        {on !== null ? <CheckMark on={on} round size={20} />
          : n.locked ? <Icon name="lock" size={14} color={t.label2} /> : n.pinned ? <Icon name="pin" size={14} color={t.accent} /> : null}
      </View>
      {preview.map((b, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
          {b.k === "c" ? (on === null ? <Press accessibilityRole="checkbox" accessibilityState={{ checked: false }} accessibilityLabel={b.text} hitSlop={{ top: 7, bottom: 7, left: 14, right: 8 }} onPress={() => tick(b)}><CheckMark on={false} size={18} /></Press> : <CheckMark on={false} size={18} />) : b.k === "b" ? <T v="footnote" c="label2">•</T> : null}
          <T v={b.k === "h" ? "callout" : "footnote"} c={b.k === "h" ? "label" : "label2"} lines={b.k === "t" && !wide ? 4 : 1} style={{ flex: 1, ...(b.k === "h" ? { fontFamily: font.semibold } : {}) }}>{b.text}</T>
        </View>
      ))}
      {p.total ? (
        <View style={{ marginTop: 4, gap: 4 }}>
          <Progress height={6} value={p.done / p.total} color={t.green} label="Done" />
          <T v="caption" c="label2">{p.done}/{p.total} done</T>
        </View>
      ) : null}
      {n.labels?.length || voice || soon ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 2, alignItems: "center" }}>
          {soon ? <Icon name="bell" size={14} color={t.label2} /> : null}
          {voice ? <Icon name="wave" size={14} color={t.label2} /> : null}
          {(n.labels || []).slice(0, 3).map((l) => <View key={l} style={{ paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: t.fill, justifyContent: "center" }}><T v="caption" c="label2">{l}</T></View>)}
        </View>
      ) : null}
    </View>
  );
}
