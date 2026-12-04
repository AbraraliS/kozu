// Entries found in bank and UPI messages, waiting for one tap.
import { markSmsDone } from "../lib/capture";
import { router, Stack } from "expo-router";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { saveProposals, useAccounts, usePending } from "../lib/hooks";
import { useDraft } from "../lib/draft";
import { useVault } from "../lib/vault";
import { Button, Card, Empty, IconButton, T, haptic } from "../ui/kit";
import { NavHeader } from "../ui/Screen";
import { EntryRow } from "../ui/money";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

export default function Inbox() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const pending = usePending();
  const accounts = useAccounts();
  const addAll = async () => {
    const ok = pending.filter((p) => (p.proposal.kind === "income" ? p.proposal.to : p.proposal.from));
    await saveProposals(ok.map((p) => p.proposal), "sms");
    await markSmsDone(ok.map((p) => p.smsId));
    for (const p of ok) await useVault.getState().remove("pending", p.id);
    haptic.success();
    toast(`${ok.length} added`);
    if (ok.length === pending.length) router.back();
  };
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: space.l, paddingTop: insets.top + 12, paddingBottom: 140 }}>
        <View style={{ marginBottom: space.l }}><NavHeader title="From your bank" /></View>
        {pending.length ? (
          <Card pad={false}>
            {pending.map((p, i) => (
              <View key={p.id}>
                <EntryRow swipe={false} t={{ ...p.proposal, id: p.id } as any} accounts={accounts} showDate last onPress={() => {
                  useDraft.getState().set({ aiAlt: undefined, aiNote: undefined, refining: false, proposals: [p.proposal], words: [], text: p.raw, source: "sms", photo: undefined, pendingIds: [p.id] });
                  router.push("/review");
                }} />
                <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: space.l, paddingBottom: 12, borderBottomWidth: i === pending.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
                  <T v="caption" c="label3" style={{ flex: 1 }} lines={2}>{p.raw}</T>
                  <Button title="Skip" kind="secondary" small onPress={async () => { await markSmsDone([p.smsId]); await useVault.getState().remove("pending", p.id); }} />
                </View>
              </View>
            ))}
          </Card>
        ) : (
          <Empty icon="sms" title="All caught up" sub="New bank and UPI messages show up here." />
        )}
      </ScrollView>
      {pending.length ? (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: space.l, paddingBottom: insets.bottom + space.l }}>
          <Button title={`Add all ${pending.length}`} onPress={addAll} />
        </View>
      ) : null}
    </View>
  );
}
