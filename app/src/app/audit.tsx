// Changes to entries: every entry added, edited (with the old amount) and deleted, newest first. Nothing in a
// ledger changes without a trace. Tap one to open the entry (deleted ones are in the recycle bin).
import { router } from "expo-router";
import { useMemo } from "react";
import { FlatList, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { auditLog } from "../lib/audit";
import { useAccounts } from "../lib/hooks";
import { useVault } from "../lib/vault";
import { Icon } from "../ui/Icon";
import { Empty, IconButton, Press, T, rupees, usePrivacy } from "../ui/kit";
import { hiddenMoney } from "../lib/currency";
import { txnLook } from "../ui/money";
import { space, useTheme } from "../ui/theme";

export default function Audit() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const accounts = useAccounts();
  const txnMap = useVault((s) => s.data.txn);
  const binMap = useVault((s) => s.data.bin);
  const hide = usePrivacy((s) => s.hide);
  const log = useMemo(() => auditLog(Object.values(txnMap), Object.values(binMap), (x) => txnLook(x, accounts).title).slice(0, 300), [txnMap, binMap, accounts]);
  const when = (at: number) => (at ? new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "Earlier");
  const m = (n: number) => (hide ? hiddenMoney(undefined, "••") : rupees(n));
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingTop: insets.top + 8, paddingHorizontal: space.m, paddingBottom: 6 }}>
        <IconButton icon="back" label="Back" onPress={() => router.back()} />
        <T v="headline" center style={{ flex: 1 }}>Changes</T>
        <View style={{ width: 40 }} />
      </View>
      <FlatList
        data={log}
        keyExtractor={(e, i) => `${e.id}-${e.what}-${i}`}
        initialNumToRender={20}
        contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 40 }}
        ListEmptyComponent={<Empty icon="clock" title="No changes yet" sub="Entries you add, edit or delete show here." />}
        renderItem={({ item: e, index }) => (
          <Press testID={`audit-${index}`} disabled={e.what === "deleted"} onPress={() => (e.what === "deleted" ? router.push("/bin") : router.push({ pathname: "/entry", params: { id: e.id } }))} scaleTo={0.99}
            style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11, borderBottomWidth: 0.5, borderColor: t.sep }}>
            <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: e.what === "deleted" ? t.red + "22" : e.what === "edited" ? t.orange + "22" : t.green + "22" }}>
              <Icon name={e.what === "deleted" ? "trash" : e.what === "edited" ? "edit" : "add"} size={17} color={e.what === "deleted" ? t.red : e.what === "edited" ? t.orange : t.green} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="callout" lines={1}>{e.title}</T>
              <T v="footnote" c="label2">{e.what === "added" ? "Added" : e.what === "edited" ? "Edited" : "Deleted"} · {when(e.at)}</T>
            </View>
            <View style={{ alignItems: "flex-end" }}>
              <T v="callout" style={{ textDecorationLine: e.what === "deleted" ? "line-through" : "none" }}>{m(e.amount)}</T>
              {e.what === "edited" && e.before !== undefined && e.before !== e.amount ? <T v="caption" c="label3" style={{ textDecorationLine: "line-through" }}>{m(e.before)}</T> : null}
            </View>
          </Press>
        )}
      />
    </View>
  );
}
