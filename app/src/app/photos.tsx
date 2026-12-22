// Every photo in the wallet in one place: a grid by item, tap to view, share or save.
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { typeOf } from "../lib/cards";
import { useCards } from "../lib/hooks";
import { loadPhoto } from "../lib/vault";
import { Empty, T } from "../ui/kit";
import { PhotoViewer } from "../ui/PhotoViewer";
import { NavHeader } from "../ui/Screen";
import { Page } from "../ui/Page";
import { radius, space, useTheme } from "../ui/theme";

type Item = { pid: string; card: string; cardId: string };

export default function Photos() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cards = useCards();
  const items = useMemo<Item[]>(() => cards.flatMap((c) => (c.photos || []).map((pid) => ({ pid, cardId: c.id, card: c.bank || c.store || c.org || c.title || typeOf(c.cardType).label }))), [cards]);
  const [uris, setUris] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      for (const it of items) {
        if (!live) return;
        if (uris[it.pid]) continue;
        const u = await loadPhoto(it.pid);
        if (u && live) setUris((m) => ({ ...m, [it.pid]: u }));
      }
    })();
    return () => { live = false; };
  }, [items.length]);
  const cols = 3;
  const size = (width - space.l * 2 - 8 * (cols - 1)) / cols;
  const shown = items.map((it) => uris[it.pid]).filter(Boolean) as string[];
  return (
    <Page style={{ paddingTop: insets.top + 8, paddingHorizontal: space.l }}>
      <NavHeader title="Photos" />
      {items.length ? (
        <FlatList data={items} numColumns={cols} keyExtractor={(it) => it.pid} columnWrapperStyle={{ gap: 8 }} contentContainerStyle={{ gap: 8, paddingBottom: insets.bottom + 40 }}
          renderItem={({ item }) => (
            <Pressable testID={`gallery-${item.pid}`} onPress={() => { const k = shown.indexOf(uris[item.pid]); if (k >= 0) setOpen(k); }} onLongPress={() => router.push({ pathname: "/card/[id]", params: { id: item.cardId } })}>
              <View style={{ width: size, height: size, borderRadius: radius.m, overflow: "hidden", backgroundColor: t.fill }}>
                {uris[item.pid] ? <Image source={{ uri: uris[item.pid] }} style={{ width: "100%", height: "100%" }} contentFit="cover" transition={120} /> : null}
              </View>
              <T v="caption" c="label2" lines={1} style={{ width: size, marginTop: 4 }}>{item.card}</T>
            </Pressable>
          )} />
      ) : (
        <Empty title="No photos yet" sub="Photos you add to wallet items show here." />
      )}
      {open !== null ? <PhotoViewer photos={shown} start={open} title="Wallet photo" onClose={() => setOpen(null)} /> : null}
    </Page>
  );
}
