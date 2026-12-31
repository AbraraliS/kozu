// Every photo in the wallet in one place: a grid by item, tap to view, share or save.
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, Pressable, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { typeOf } from "../lib/cards";
import { useCards } from "../lib/hooks";
import { Empty, T } from "../ui/kit";
import { Picture, PhotoViewer } from "../ui/PhotoViewer";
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
  const [open, setOpen] = useState<number | null>(null);
  const cols = 3;
  const size = (width - space.l * 2 - 8 * (cols - 1)) / cols;
  const ids = useMemo(() => items.map((it) => it.pid), [items]);
  return (
    <Page style={{ paddingTop: insets.top + 8, paddingHorizontal: space.l }}>
      <NavHeader title="Photos" />
      {items.length ? (
        <FlatList data={items} numColumns={cols} keyExtractor={(it) => it.pid} columnWrapperStyle={{ gap: 8 }} contentContainerStyle={{ gap: 8, paddingBottom: insets.bottom + 40 }}
          initialNumToRender={15} windowSize={5}
          renderItem={({ item, index }) => (
            <Pressable testID={`gallery-${item.pid}`} onPress={() => setOpen(index)} onLongPress={() => router.push({ pathname: "/card/[id]", params: { id: item.cardId } })}>
              <View style={{ width: size, height: size, borderRadius: radius.m, overflow: "hidden", backgroundColor: t.fill }}>
                <Picture p={item.pid} style={{ width: "100%", height: "100%" }} fit="cover" />
              </View>
              <T v="caption" c="label2" lines={1} style={{ width: size, marginTop: 4 }}>{item.card}</T>
            </Pressable>
          )} />
      ) : (
        <Empty icon="photo" title="No photos yet" sub="Photos from wallet items show here." />
      )}
      {open !== null ? <PhotoViewer photos={ids} start={open} title="Wallet photo" onClose={() => setOpen(null)} /> : null}
    </Page>
  );
}
