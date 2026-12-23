// Writing the diary: the same full page as notes, for one day. Saves as you write and before Kozu locks.
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Writer, type WriterRef } from "../../features/notes/Writer";
import { diaryBlocks, withBlocks, type DiaryRec } from "../../lib/diary";
import { friendlyError } from "../../lib/errors";
import { saveDiary, useDiaries, useNotes, useSettings, type Diary } from "../../lib/hooks";
import { today } from "../../lib/money";
import { noteLook } from "../../lib/notelook";
import { filesIn, findNote, isBlank, type Block } from "../../lib/notes";
import { getVaultKey, onBeforeLock, useVault } from "../../lib/vault";
import { IconButton, T } from "../../ui/kit";
import { toast } from "../../ui/toast";
import { space, useTheme } from "../../ui/theme";

export default function DiaryWrite() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ date?: string; ask?: string }>();
  const [day] = useState(() => (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today()));
  const settings = useSettings();
  const notes = useNotes();
  useDiaries();
  const find = () => (Object.values(useVault.getState().data.diary) as Diary[]).find((d) => d.date === day);
  const [start] = useState<Block[]>(() => { const b = diaryBlocks(find() || null); if (params.ask) return [...b.filter((x, i) => i < b.length - 1 || x.text.trim()), { k: "h", text: params.ask.slice(0, 80) }, { k: "t", text: "" }]; return b.length ? b : [{ k: "t", text: "" }]; });
  const blocks = useRef(start);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const page = useRef<WriterRef>(null);
  const next = () => withBlocks({ ...(find() || { date: day }), date: day } as DiaryRec, isBlank(blocks.current) ? [] : blocks.current);
  const store = async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    await saveDiary(next()).catch((e) => { dirty.current = true; toast(friendlyError(e, "Could not save the diary. Try again."), { error: true }); });
  };
  useEffect(() => {
    const session = getVaultKey();
    const off = onBeforeLock(() => {
      if (!dirty.current) return;
      dirty.current = false;
      void useVault.getState().put("diary", { ...(find() || {}), ...next() } as any).catch(() => {}); // encrypts before its first await
    });
    return () => {
      off();
      void store().then(() => {
        const rec = find();
        if (!rec || getVaultKey() !== session) return;
        const left = new Set(filesIn(blocks.current));
        for (const f of filesIn(start)) if (!left.has(f)) {
          const at = start.findIndex((b) => b.text === f || b.au === f);
          void useVault.getState().binPhoto(f, "diary", rec.id, Math.max(0, at), start[at]).catch(() => {});
        }
      });
    };
  }, []);
  const look = useMemo(() => noteLook(null, settings.noteStyle, t.dark, t.bg), [settings.noteStyle, t]);
  const around = useMemo(() => ({ labels: [], info: "", links: [], titles: notes.map((n) => n.title).filter(Boolean) }), [notes]);
  return (
    <View testID="diary-write" style={{ flex: 1, backgroundColor: look.bg }}>
      <Writer ref={page} title={null} blocks={start} look={look} around={around} focus="end" placeholder="How was the day?"
        onBlocks={(b) => { blocks.current = b; dirty.current = true; clearTimeout(timer.current); timer.current = setTimeout(() => void store(), 600); }}
        onEvent={(m) => {
          if (m.t !== "link") return;
          const n = findNote(notes as any, m.title);
          if (n?.id) void store().then(() => router.push({ pathname: "/note/[id]", params: { id: n.id! } }));
          else toast("No note has that name.");
        }}
        header={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingTop: insets.top + 8, paddingHorizontal: space.l, paddingBottom: 8 }}>
            <IconButton icon="back" label="Back" size={44} onPress={() => router.back()} />
            <T v="headline" lines={1} style={{ flex: 1, color: look.label }}>{new Date(`${day}T12:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</T>
          </View>
        } />
    </View>
  );
}
