// Notes: a staggered two-column grid (pinned first, then newest), label filters, archive and search.
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Share, TextInput, View } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import { Note, useNotes } from "../../lib/hooks";
import { allLabels, masonry, matches, progress, sortNotes, toText } from "../../lib/notes";
import { loadPhoto, useVault } from "../../lib/vault";
import { Icon } from "../../ui/Icon";
import { Chip, Empty, IconButton, Press, T } from "../../ui/kit";
import { Fab, Screen } from "../../ui/Screen";
import { font, radius, space, useTheme } from "../../ui/theme";
import { openMenu } from "../../ui/menu";
import { toast } from "../../ui/toast";

const ARCHIVE = "\u0000archive";

export default function Notes() {
  const t = useTheme();
  const notes = useNotes();
  const [q, setQ] = useState("");
  const [label, setLabel] = useState<string | null>(null);
  const labels = useMemo(() => allLabels(notes), [notes]);
  const hasArchive = notes.some((n) => n.archived);
  const cols = useMemo(() => {
    const list = sortNotes(notes, label === ARCHIVE).filter((n) => (label && label !== ARCHIVE ? n.labels?.includes(label) : true) && matches(n, q));
    return masonry(list);
  }, [notes, q, label]);
  const shown = cols[0].length + cols[1].length;
  return (
    <Screen testID="notes" title="Notes" right={notes.length ? <IconButton icon="ask" label="Ask AI about your notes" tint={t.accent} onPress={() => router.push({ pathname: "/ask", params: { q: "What is still open in my notes? List the unfinished to-dos." } })} /> : undefined} fab={<Fab testID="new-note" label="New note" onPress={() => router.push("/note/new")} />}>
      {notes.length ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 44, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 12 }}>
            <Icon name="search" size={18} color={t.label2} />
            <TextInput testID="notes-search" value={q} onChangeText={setQ} placeholder="Search notes" placeholderTextColor={t.label3} style={{ flex: 1, color: t.label, fontFamily: font.regular, fontSize: 17, padding: 0 }} />
            {q ? <Press onPress={() => setQ("")} hitSlop={10}><Icon name="close" size={16} color={t.label3} /></Press> : null}
          </View>
          {labels.length || hasArchive ? (
            <Animated.ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l, marginTop: space.m }} contentContainerStyle={{ paddingHorizontal: space.l, gap: 8 }}>
              <Chip label="All" active={!label} onPress={() => setLabel(null)} />
              {labels.map((l) => <Chip key={l} label={l} active={label === l} onPress={() => setLabel(label === l ? null : l)} />)}
              {hasArchive ? <Chip label="Archive" icon="box" active={label === ARCHIVE} onPress={() => setLabel(label === ARCHIVE ? null : ARCHIVE)} /> : null}
            </Animated.ScrollView>
          ) : null}
          <View style={{ flexDirection: "row", gap: 10, marginTop: space.l, alignItems: "flex-start" }}>
            {cols.map((col, c) => (
              <View key={c} style={{ flex: 1, gap: 10 }}>
                {col.map((n) => <NoteCard key={n.id} n={n} />)}
              </View>
            ))}
          </View>
          {!shown ? <T v="sub" c="label2" center style={{ marginTop: space.xxl }}>{q ? "No note has that." : "Nothing here yet."}</T> : null}
        </>
      ) : (
        <View>
          <Press testID="empty-notes" scaleTo={0.98} onPress={() => router.push("/note/new")} accessibilityLabel="New note"
            style={{ alignSelf: "center", width: "62%", marginTop: space.m, borderRadius: radius.l, backgroundColor: t.surface, padding: 16, gap: 10, transform: [{ rotate: "-2deg" }], borderWidth: 1.5, borderStyle: "dashed", borderColor: t.accent }}>
            <View style={{ width: "55%", height: 12, borderRadius: 6, backgroundColor: t.label, opacity: 0.18 }} />
            {[0.8, 0.65, 0.72].map((w, i) => (
              <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Icon name={i === 0 ? "checkCircle" : "circle"} size={14} color={i === 0 ? t.green : t.label3} />
                <View style={{ width: `${w * 100}%`, height: 9, borderRadius: 5, backgroundColor: t.label3, opacity: 0.35 }} />
              </View>
            ))}
          </Press>
          <Empty title="No notes yet" sub="Lists, plans, scanned pages. Type # - [] for headings, lists and to-dos." action="New note" onAction={() => router.push("/note/new")} />
        </View>
      )}
    </Screen>
  );
}

function NoteCard({ n }: { n: Note }) {
  const t = useTheme();
  const photoId = n.blocks.find((b) => b.k === "p")?.text;
  const [photo, setPhoto] = useState<string | null>(null);
  useEffect(() => { if (photoId) loadPhoto(photoId).then(setPhoto); }, [photoId]);
  const p = progress(n.blocks);
  const preview = n.blocks.filter((b) => b.k !== "p" && b.text.trim() && !(b.k === "c" && b.done)).slice(0, 6);
  return (
    <Animated.View layout={LinearTransition.duration(200)} entering={FadeIn.duration(160)}>
      <Press testID={`note-${n.title}`} scaleTo={0.97} onPress={() => router.push({ pathname: "/note/[id]", params: { id: n.id } })}
        onLongPress={() => openMenu({ title: n.title || "Note", items: [
          { label: n.pinned ? "Unpin" : "Pin", icon: "pin", onPress: () => useVault.getState().put("note", { ...n, pinned: !n.pinned } as any) },
          { label: "Share", icon: "share", onPress: () => Share.share({ message: toText(n) }) },
          { label: n.archived ? "Move out of archive" : "Archive", icon: "box", onPress: () => useVault.getState().put("note", { ...n, archived: !n.archived } as any) },
          { label: "Delete", icon: "trash", danger: true, onPress: async () => {
            const copy = { ...n };
            await useVault.getState().remove("note", n.id);
            toast("Note deleted", { action: { label: "Undo", run: () => useVault.getState().put("note", copy as any) } });
          } },
        ] })}
        style={{ borderRadius: radius.l, backgroundColor: n.color || t.surface, overflow: "hidden" }}>
        {photo ? <Image source={{ uri: photo }} style={{ width: "100%", aspectRatio: 4 / 3 }} contentFit="cover" transition={150} /> : null}
        <View style={{ padding: 14, gap: 6 }}>
          {n.title || n.pinned ? (
            <View style={{ flexDirection: "row", gap: 6, alignItems: "flex-start" }}>
              {n.title ? <T v="headline" lines={2} style={{ flex: 1 }}>{n.title}</T> : <View style={{ flex: 1 }} />}
              {n.pinned ? <Icon name="pin" size={14} color={t.accent} /> : null}
            </View>
          ) : null}
          {preview.map((b, i) => (
            <View key={i} style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
              {b.k === "c" ? <Icon name="circle" size={13} color={t.label3} /> : b.k === "b" ? <T v="footnote" c="label2">•</T> : null}
              <T v={b.k === "h" ? "callout" : "footnote"} c={b.k === "h" ? "label" : "label2"} lines={b.k === "t" ? 4 : 1} style={{ flex: 1, fontFamily: b.k === "h" ? font.semibold : undefined }}>{b.text}</T>
            </View>
          ))}
          {p.total ? (
            <View style={{ marginTop: 4, gap: 4 }}>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: t.fill, overflow: "hidden" }}>
                <View style={{ width: `${(p.done / p.total) * 100}%`, height: 4, backgroundColor: t.green }} />
              </View>
              <T v="caption" c="label3">{p.done}/{p.total} done</T>
            </View>
          ) : null}
          {n.labels?.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 2 }}>
              {n.labels.slice(0, 3).map((l) => (
                <View key={l} style={{ paddingHorizontal: 8, height: 22, borderRadius: 11, backgroundColor: t.fill, justifyContent: "center" }}><T v="caption" c="label2">{l}</T></View>
              ))}
            </View>
          ) : null}
        </View>
      </Press>
    </Animated.View>
  );
}
