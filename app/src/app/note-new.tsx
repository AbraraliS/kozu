// Start a note from a template: Kozu's, or one you saved from your own note (hold yours to delete it).
import { router, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNoteTemplates } from "../lib/hooks";
import { noteIcon } from "../lib/noteicon";
import { TEMPLATES } from "../lib/notes";
import { useVault } from "../lib/vault";
import { Chip, T } from "../ui/kit";
import { openMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { space } from "../ui/theme";

export default function NoteNew() {
  const insets = useSafeAreaInsets();
  const { folder } = useLocalSearchParams<{ folder?: string }>();
  const own = useNoteTemplates();
  const start = (params: { tpl?: string; own?: string }) => router.replace({ pathname: "/note/[id]", params: { id: "new", ...params, ...(folder ? { folder } : {}) } });
  const wrap = { flexDirection: "row", flexWrap: "wrap", gap: 8 } as const;
  return (
    <View testID="note-new" style={{ padding: space.l, paddingTop: space.xl, paddingBottom: insets.bottom + space.xl, gap: space.m }}>
      <T v="title">New note</T>
      <View style={wrap}>{TEMPLATES.map((x) => <Chip key={x.id} testID={`tpl-${x.id}`} icon={x.icon} label={x.label} onPress={() => start({ tpl: x.id })} />)}</View>
      {own.length ? (
        <>
          <T v="caption" c="label2">Yours</T>
          <View style={wrap}>
            {own.map((n) => <Chip key={n.id} icon={noteIcon(n)} label={`${n.emoji ? `${n.emoji} ` : ""}${n.title || "Untitled"}`} onPress={() => start({ own: n.id })}
              onLongPress={() => openMenu({ title: n.title, items: [{ label: "Delete template", icon: "trash", danger: true, onPress: async () => { await useVault.getState().remove("note", n.id); toast("Template moved to the recycle bin"); } }] })} />)}
          </View>
        </>
      ) : null}
    </View>
  );
}
