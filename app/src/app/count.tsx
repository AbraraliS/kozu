// Close the day: count the notes in the cash box; Kozu shows the book balance and the difference,
// and can book the difference so the book matches the drawer.
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBalances } from "../lib/hooks";
import { balances, countTotal, DENOMS, nowTime, today } from "../lib/money";
import { useDraft } from "../lib/draft";
import { useVault } from "../lib/vault";
import { Button, Card, Chip, T, haptic, rupees } from "../ui/kit";
import { toast } from "../ui/toast";
import { font, radius, space, useTheme } from "../ui/theme";

export default function Count() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { accounts, txns } = useBalances();
  const day = useDraft((s) => s.day);
  const cashes = accounts.filter((a) => a.kind === "cash" && !a.archived);
  const [acc, setAcc] = useState(cashes[0]?.id);
  const [denoms, setDenoms] = useState<Record<string, number>>({});
  const book = useMemo(() => (acc ? balances(accounts, txns, day)[acc] || 0 : 0), [acc, accounts, txns, day]);
  const counted = countTotal(denoms);
  const diff = counted - book;

  const save = async (adjust: boolean) => {
    if (!acc) return;
    await useVault.getState().put("count", { date: day, account: acc, denoms, counted, book });
    if (adjust && diff !== 0) {
      await useVault.getState().put("txn", diff > 0
        ? { kind: "income", amount: diff, to: acc, category: "Other", note: "Cash count: extra", date: day, time: day === today() ? nowTime() : undefined, source: "manual" }
        : { kind: "expense", amount: -diff, from: acc, category: "Other", note: "Cash count: short", date: day, time: day === today() ? nowTime() : undefined, source: "manual" });
    }
    haptic.success();
    toast(diff === 0 ? "Cash matches the book" : adjust ? "Book matched to the count" : "Count saved");
    router.back();
  };

  return (
    <View style={{ flex: 1 }}>
      <KeyboardAwareScrollView nestedScrollEnabled bottomOffset={32} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: 28, paddingBottom: 200 }}>
        <T v="title">Count cash</T>
        {cashes.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: space.m }}>
            {cashes.map((c) => <Chip key={c.id} label={c.name} active={c.id === acc} onPress={() => setAcc(c.id)} />)}
          </ScrollView>
        ) : null}
        <Card pad={false} style={{ marginTop: space.l }}>
          {DENOMS.map((d, i) => (
            <View key={d} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, height: 54, borderBottomWidth: i === DENOMS.length - 1 ? 0 : 0.5, borderColor: t.sep }}>
              <T v="headline" num style={{ width: 70 }}>₹{d}</T>
              <T v="callout" c="label3">×</T>
              <TextInput
                testID={`denom-${d}`}
                keyboardType="number-pad"
                placeholder="0"
                placeholderTextColor={t.label3}
                onChangeText={(s) => setDenoms((x) => ({ ...x, [d]: Number(s.replace(/\D/g, "")) || 0 }))}
                style={{ width: 92, height: 44, marginLeft: 12, borderRadius: 12, backgroundColor: t.fill, textAlign: "center", color: t.label, fontFamily: font.semibold, fontSize: 17 }}
              />
              <T v="callout" c="label2" num style={{ flex: 1, textAlign: "right" }}>{denoms[d] ? rupees(d * denoms[d]) : ""}</T>
            </View>
          ))}
        </Card>
      </KeyboardAwareScrollView>
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: space.l, paddingBottom: insets.bottom + space.l, backgroundColor: t.bg, gap: 10 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <View><T v="caption" c="label2">Counted</T><T v="title3" num>{rupees(counted)}</T></View>
          <View style={{ alignItems: "center" }}><T v="caption" c="label2">In book</T><T v="title3" num>{rupees(book)}</T></View>
          <View style={{ alignItems: "flex-end" }}><T v="caption" c="label2">Difference</T><T testID="count-diff" v="title3" num c={diff === 0 ? "green" : diff > 0 ? "blue" : "red"}>{rupees(diff, true)}</T></View>
        </View>
        {diff !== 0 && counted > 0 ? (
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Button title="Just save" kind="secondary" style={{ flex: 1 }} onPress={() => save(false)} />
            <Button testID="count-match" title="Match book" style={{ flex: 1 }} onPress={() => save(true)} />
          </View>
        ) : (
          <Button testID="count-save" title="Save count" disabled={!counted} onPress={() => save(false)} />
        )}
      </View>
    </View>
  );
}
