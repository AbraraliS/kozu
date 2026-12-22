// How the page looks: paper, colour, gradient or own photo, font, size and width. Changes show on the page at once;
// "Use for all notes" makes it the look of every note that has none of its own.
import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { jpegBase64, pickImage } from "../../lib/capture";
import { friendlyError } from "../../lib/errors";
import { saveSettings, useSettings } from "../../lib/hooks";
import { FONTS, PAPERS, SIZES, TINTS, type NoteStyle } from "../../lib/notelook";
import { loadPhoto, savePhoto } from "../../lib/vault";
import { Icon } from "../../ui/Icon";
import { Chip, Press, T, haptic } from "../../ui/kit";
import { toast } from "../../ui/toast";
import { useTheme } from "../../ui/theme";

export function StylePanel({ style, onChange }: { style: NoteStyle; onChange: (s: NoteStyle | undefined) => void }) {
  const t = useTheme();
  const settings = useSettings();
  const set = (patch: NoteStyle) => {
    haptic.tap();
    const next = { ...style, ...patch };
    onChange(Object.fromEntries(Object.entries(next).filter(([, v]) => v !== undefined && v !== false)) as NoteStyle);
  };
  const addPhoto = async () => {
    try {
      const uri = await pickImage();
      if (!uri) return;
      const id = await savePhoto(await jpegBase64(uri, 1280, 0.75));
      await saveSettings({ noteBgs: [id, ...(settings.noteBgs || [])].slice(0, 12) });
      set({ photo: id });
    } catch (e) { toast(friendlyError(e, "Could not add the photo"), { error: true }); }
  };
  const ring = (on: boolean) => ({ width: 44, height: 44, borderRadius: 14, overflow: "hidden" as const, borderWidth: on ? 2.5 : 1, borderColor: on ? t.accent : t.sep, alignItems: "center" as const, justifyContent: "center" as const });
  return (
    <ScrollView testID="style-panel" style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Press testID="tint-none" accessibilityRole="button" accessibilityLabel="No colour" accessibilityState={{ selected: !style.tint }} onPress={() => set({ tint: undefined })} style={[ring(!style.tint), { backgroundColor: t.bg }]}><Icon name="close" size={16} color={t.label3} /></Press>
        {TINTS.map((x) => {
          const [a, b] = t.dark ? x.dark : x.light;
          return <Press key={x.id} testID={`tint-${x.id}`} accessibilityRole="button" accessibilityLabel={x.label} accessibilityState={{ selected: style.tint === x.id }} onPress={() => set({ tint: x.id })}
            style={[ring(style.tint === x.id), { experimental_backgroundImage: `linear-gradient(${a}, ${b || a})` } as any]} />;
        })}
      </ScrollView>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Press testID="bg-add" accessibilityRole="button" accessibilityLabel="Add a background photo" onPress={addPhoto} style={ring(false)}><Icon name="photo" size={20} color={t.label2} /></Press>
        {[...new Set([...(style.photo ? [style.photo] : []), ...(settings.noteBgs || [])])].map((id) => <Bg key={id} id={id} on={style.photo === id} box={ring(style.photo === id)} onPress={() => set({ photo: style.photo === id ? undefined : id })} />)}
      </ScrollView>
      <Chips items={PAPERS} value={style.paper || "plain"} onPick={(v) => set({ paper: v === "plain" ? undefined : v as NoteStyle["paper"] })} />
      <Chips items={FONTS} value={style.font || "sans"} onPick={(v) => set({ font: v === "sans" ? undefined : v as NoteStyle["font"] })} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {SIZES.map((n, i) => <Chip key={n} testID={`size-${n}`} label={["Small", "Normal", "Large", "Largest"][i]} active={(style.size || 100) === n} onPress={() => set({ size: n === 100 ? undefined : n })} />)}
        <Chip testID="wide" label="Wide page" active={!!style.wide} onPress={() => set({ wide: !style.wide })} />
      </ScrollView>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Chip testID="style-all" icon="check" label="Use for all notes" onPress={() => { void saveSettings({ noteStyle: style }); haptic.success(); toast("All notes without their own look use this now"); }} />
        <Chip testID="style-reset" icon="undo" label="Default" onPress={() => { haptic.tap(); onChange(undefined); }} />
      </View>
    </ScrollView>
  );
}

function Chips({ items, value, onPick }: { items: readonly (readonly [string, string])[]; value: string; onPick: (v: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
      {items.map(([k, label]) => <Chip key={k} testID={`look-${k}`} label={label} active={value === k} onPress={() => onPick(k)} />)}
    </ScrollView>
  );
}
function Bg({ id, on, box, onPress }: { id: string; on: boolean; box: object; onPress: () => void }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => { let live = true; loadPhoto(id).then((u) => { if (live) setUri(u); }).catch(() => {}); return () => { live = false; }; }, [id]);
  return <Press accessibilityRole="button" accessibilityLabel="Background photo" accessibilityState={{ selected: on }} onPress={onPress} style={box}>{uri ? <Image source={{ uri }} style={{ width: 44, height: 44 }} contentFit="cover" /> : <T v="caption"> </T>}</Press>;
}
