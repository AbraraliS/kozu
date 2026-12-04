// Notes: pinned first, then newest. Search across titles and text.
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { TextInput, View } from "react-native";
import { useNotes } from "../../lib/hooks";
import { Icon } from "../../ui/Icon";
import { Empty, Press, T } from "../../ui/kit";
import { Fab, Screen } from "../../ui/Screen";
import { font, radius, space, useTheme } from "../../ui/theme";

export default function Notes() {
  const t = useTheme();
  const notes = useNotes();
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = s ? notes.filter((n) => (n.title + " " + n.blocks.map((b) => b.text).join(" ")).toLowerCase().includes(s)) : notes;
    return [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [notes, q]);
  return (
    <Screen testID="notes" title="Notes" fab={<Fab testID="new-note" label="New note" onPress={() => router.push("/note/new")} />}>
      {notes.length ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 42, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 12, marginBottom: space.l }}>
            <Icon name="search" size={18} color={t.label2} />
            <TextInput value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={t.label3} style={{ flex: 1, color: t.label, fontFamily: font.regular, fontSize: 17, padding: 0 }} />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            {shown.map((n) => {
              const todo = n.blocks.filter((b) => b.k === "c");
              const done = todo.filter((b) => b.done).length;
              const preview = n.blocks.slice(0, 5);
              return (
                <Press key={n.id} testID={`note-${n.title}`} scaleTo={0.97} onPress={() => router.push({ pathname: "/note/[id]", params: { id: n.id } })}
                  style={{ width: "48.5%", minHeight: 120, borderRadius: radius.l, backgroundColor: n.color || t.surface, padding: 14, gap: 6 }}>
                  <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                    <T v="headline" lines={2} style={{ flex: 1 }}>{n.title || "Untitled"}</T>
                    {n.pinned ? <Icon name="pin" size={14} color={t.accent} /> : null}
                  </View>
                  {preview.map((b, i) => (
                    <View key={i} style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
                      {b.k === "c" ? <Icon name={b.done ? "checkCircle" : "circle"} size={14} color={b.done ? t.green : t.label3} /> : null}
                      <T v="footnote" c={b.done ? "label3" : "label2"} lines={2} style={{ flex: 1, textDecorationLine: b.done ? "line-through" : "none" }}>{b.text}</T>
                    </View>
                  ))}
                  {todo.length ? <T v="caption" c="label3" style={{ marginTop: "auto" }}>{done}/{todo.length} done</T> : null}
                </Press>
              );
            })}
          </View>
        </>
      ) : (
        <View>
          <Press testID="empty-notes" scaleTo={0.98} onPress={() => router.push("/note/new")} accessibilityLabel="New note"
            style={{ alignSelf: "center", width: "62%", marginTop: space.m, borderRadius: radius.l, backgroundColor: t.surface, padding: 16, gap: 10, transform: [{ rotate: "-2deg" }],
              borderWidth: 1.5, borderStyle: "dashed", borderColor: t.accent }}>
            <View style={{ width: "55%", height: 12, borderRadius: 6, backgroundColor: t.label, opacity: 0.18 }} />
            {[0.8, 0.65, 0.72].map((w, i) => (
              <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Icon name={i === 0 ? "checkCircle" : "circle"} size={14} color={i === 0 ? t.green : t.label3} />
                <View style={{ width: `${w * 100}%`, height: 9, borderRadius: 5, backgroundColor: t.label3, opacity: 0.35 }} />
              </View>
            ))}
          </Press>
          <Empty title="No notes yet" sub="Lists, plans, things to remember. Kosh can turn a messy note into a checklist." action="New note" onAction={() => router.push("/note/new")} />
        </View>
      )}
    </Screen>
  );
}
