// Recycle bin: what was deleted in the last 30 days. Restore it, or wipe it for good.
import { router } from "expo-router";
import { useEffect, useMemo } from "react";
import { FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BIN_DAYS, binTitle, type BinItem } from "../lib/bin";
import { saveIpo } from "../lib/ipoStore";
import { useVault } from "../lib/vault";
import { Button, Card, Empty, IconButton, Press, T, haptic } from "../ui/kit";
import { openMenu } from "../ui/menu";
import { toast } from "../ui/toast";
import { Page } from "../ui/Page";
import { radius, space, useTheme } from "../ui/theme";

export default function Bin() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const binMap = useVault((s) => s.data.bin);
  const items = useMemo(() => (Object.values(binMap) as unknown as BinItem[]).sort((a, b) => b.deletedAt - a.deletedAt), [binMap]);

  // Items older than 30 days leave by themselves.
  useEffect(() => { useVault.getState().emptyBin(true); }, []);

  const left = (b: BinItem) => Math.max(0, BIN_DAYS - Math.floor((Date.now() - b.deletedAt) / 86400000));
  const wipe = () =>
    openMenu({
      title: `Delete ${items.length} item${items.length === 1 ? "" : "s"} for good? This cannot be undone.`,
      items: [{ label: "Empty recycle bin", icon: "trash", danger: true, testID: "bin-empty-yes", onPress: async () => {
        const n = await useVault.getState().emptyBin();
        haptic.success();
        toast(`Deleted ${n} for good`);
      } }],
    });

  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <T v="headline" center style={{ flex: 1 }}>Recycle bin</T>
        <View style={{ width: 40 }} />
      </View>
      <FlatList
        data={items}
        keyExtractor={(b) => b.id}
        contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 40, width: "100%", maxWidth: 760, alignSelf: "center" }}
        ListHeaderComponent={items.length ? (
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.m, marginHorizontal: 4 }}>
            <T v="footnote" c="label2" style={{ flex: 1 }}>Kept for {BIN_DAYS} days, then deleted for good.</T>
            <Button testID="bin-empty" title="Empty" kind="danger" small icon="trash" onPress={wipe} />
          </View>
        ) : undefined}
        renderItem={({ item: b, index }) => {
          const { kind, name } = binTitle(b);
          const last = index === items.length - 1;
          return (
            <View style={{ backgroundColor: t.surface, borderTopLeftRadius: index === 0 ? radius.l : 0, borderTopRightRadius: index === 0 ? radius.l : 0, borderBottomLeftRadius: last ? radius.l : 0, borderBottomRightRadius: last ? radius.l : 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: space.l, paddingRight: 8, minHeight: 64, borderBottomWidth: last ? 0 : 0.5, borderColor: t.sep }}>
                <View style={{ flex: 1, paddingVertical: 10 }}>
                  <T v="body" lines={1}>{name || kind}</T>
                  <T v="footnote" c="label2">{kind} · {left(b)} days left</T>
                </View>
                <Press testID={`restore-${index}`} onPress={async () => { await useVault.getState().restore(b.id); if (b.of === "ipo") await saveIpo(b.rec); /* its khata entries come back too */ haptic.success(); toast(`${kind} restored`); }}
                  style={{ paddingHorizontal: 14, height: 36, borderRadius: 18, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
                  <T v="callout" style={{ color: t.accent, fontWeight: "600" }}>Restore</T>
                </Press>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={<Card><Empty icon="trash" title="Recycle bin is empty" sub={`Deleted entries, pages, notes and wallet items wait here for ${BIN_DAYS} days.`} /></Card>}
      />
    </Page>
  );
}
