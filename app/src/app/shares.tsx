// Note links you made that still work, each with a Stop button. The server knows only when they were made and end.
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { friendlyError } from "../lib/errors";
import { sharedLinks, stopSharedLink, type SharedLink } from "../lib/sync";
import { SkeletonRows } from "../ui/glassy";
import { Button, Card, Empty, T, haptic } from "../ui/kit";
import { Page } from "../ui/Page";
import { SheetScroll } from "../ui/SheetScroll";
import { space, useTheme } from "../ui/theme";
import { toast } from "../ui/toast";

const day = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export default function Shares() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<SharedLink[] | null>(null);
  const [say, setSay] = useState("");
  const load = () => sharedLinks().then((r) => { setList(r.shares); setSay(r.off ? "Turn on sync to share notes as links." : ""); }).catch((e) => { setList([]); setSay(friendlyError(e, "Could not load your links. Check the internet and try again.")); });
  useEffect(() => { void load(); }, []);
  const stop = async (id: string) => {
    try { await stopSharedLink(id); haptic.success(); toast("Link stopped"); await load(); } catch (e) { toast(friendlyError(e), { error: true }); }
  };
  return (
    <Page>
      <SheetScroll testID="shares" contentContainerStyle={{ padding: space.l, paddingTop: space.xl, paddingBottom: insets.bottom + 40, gap: space.m }}>
        <T v="title">Shared links</T>
        {list === null ? <Card pad={false}><SkeletonRows rows={2} /></Card> : list.length ? (
          <Card pad={false}>
            {list.map((s, i) => (
              <View key={s.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: space.l, paddingVertical: 12, borderBottomWidth: i === list.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
                <View style={{ flex: 1 }}>
                  <T v="callout">{s.mode === "private" ? "With a password" : "Anyone with the link"}{s.burn ? ", opens once" : ""}</T>
                  <T v="footnote" c="label2">Made {day(s.createdAt)} · ends {day(s.expiresAt)}</T>
                </View>
                <Button small kind="danger" title="Stop" onPress={() => void stop(s.id)} />
              </View>
            ))}
          </Card>
        ) : <Empty icon="link" title={say ? "Nothing to show" : "No links are open"} sub={say || "Shared notes show here."} />}
      </SheetScroll>
    </Page>
  );
}
