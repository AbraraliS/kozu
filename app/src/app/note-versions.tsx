// Earlier versions of one note, kept on this phone only (lib/notever). Restore keeps the present text as a version too.
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlocksView } from "../features/notes/BlocksView";
import type { Note } from "../lib/hooks";
import { keepVersion, type NoteVersions, type Version } from "../lib/notever";
import { useVault } from "../lib/vault";
import { Button, Card, Empty, Press, T, haptic } from "../ui/kit";
import { Page } from "../ui/Page";
import { toast } from "../ui/toast";
import { space } from "../ui/theme";

const when = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export default function NoteVersionsSheet() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const note = useVault((s) => s.data.note[id] as Note | undefined);
  const rec = useVault((s) => Object.values(s.data.notever).find((v) => v.note === id)) as (NoteVersions & { id: string }) | undefined;
  const [open, setOpen] = useState<number | null>(null);
  const restore = async (v: Version) => {
    if (!note) return;
    const vault = useVault.getState();
    const list = keepVersion(rec?.list, { at: note.updatedAt, title: note.title, blocks: note.blocks }, v, Date.now(), true);
    if (list) await vault.put("notever", { ...(rec || {}), note: id, list } as any);
    await vault.put("note", { ...note, title: v.title, blocks: v.blocks } as any);
    haptic.success();
    toast("Restored");
    // The open page still holds the newer text: close it and open the restored note.
    router.dismissTo("/");
    router.push({ pathname: "/note/[id]", params: { id } });
  };
  return (
    <Page>
      <ScrollView testID="note-versions-list" contentContainerStyle={{ padding: space.l, paddingTop: space.xl, paddingBottom: insets.bottom + 40, gap: space.m }}>
        <T v="title">Earlier versions</T>
        {rec?.list.length ? rec.list.map((v, i) => (
          <Card key={`${v.at}-${i}`}>
            <Press accessibilityRole="button" onPress={() => { haptic.tap(); setOpen(open === i ? null : i); }} style={{ minHeight: 44, justifyContent: "center" }}>
              <T v="headline" lines={1}>{when(v.at)}</T>
              <T v="footnote" c="label2" lines={1}>{v.title || v.blocks.find((b) => b.k !== "p" && b.text)?.text || "Untitled"}</T>
            </Press>
            {open === i ? <View style={{ gap: space.m, marginTop: space.s }}><BlocksView blocks={v.blocks} /><Button small title="Restore" icon="history" onPress={() => void restore(v)} /></View> : null}
          </Card>
        )) : <Empty title="No earlier versions" sub="Kozu keeps the last 20 as you edit, on this phone only." />}
      </ScrollView>
    </Page>
  );
}
