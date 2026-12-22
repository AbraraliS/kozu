// A demat you apply from: whose it is, how the money goes, and what they keep of the profit.
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AccountPicker } from "../features/AccountPicker";
import { friendlyError } from "../lib/errors";
import { useAccounts, useSettings } from "../lib/hooks";
import type { Demat } from "../lib/ipo";
import { removeDemat, saveDemat } from "../lib/ipoStore";
import { isLiquid } from "../lib/money";
import { Button, Field, Segmented, T, haptic } from "../ui/kit";
import { SheetScroll } from "../ui/SheetScroll";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

export default function DematSheet() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const accounts = useAccounts();
  const saved = useSettings().demats || [];
  const existing = saved.find((d) => d.id === id);
  const banks = accounts.filter((a) => a.kind === "bank" || (isLiquid(a) && a.kind !== "cash"));
  const [d, setD] = useState<Demat>(existing || { id: "", name: saved.some((x) => x.mine) ? "" : "Me", mine: !saved.some((x) => x.mine), route: "block", bank: saved[0]?.bank || banks[0]?.id });
  const [cut, setCut] = useState(String(existing?.cut || ""));
  const [busy, setBusy] = useState(false);
  const first = useRef<any>(null);
  const set = (p: Partial<Demat>) => setD((x) => ({ ...x, ...p }));
  const save = async () => {
    if (busy) return;
    if (!d.name.trim()) return toast("Whose demat is it?", { error: true });
    if (!d.bank) return toast("Pick the bank your money leaves from. Add one in Khata first.", { error: true });
    const share = parseFloat(cut) || 0;
    if (d.cutIn !== "amount" && share > 100) return toast("A share is at most 100%.", { error: true });
    setBusy(true);
    try {
      await saveDemat(d.mine ? { ...d, route: "block", cut: undefined, cutIn: undefined } : { ...d, cut: share || undefined });
      haptic.success();
      router.back();
    } catch (e) {
      setBusy(false);
      toast(friendlyError(e, "Could not save. Try again."), { error: true });
    }
  };
  const gap = { marginBottom: space.m };
  return (
    <View style={{ flex: 1 }}>
      <SheetScroll focus={!existing && !d.mine && first} style={{ flex: 1 }} contentContainerStyle={{ padding: space.l, paddingTop: 24 }}>
        <T v="title3" style={{ marginBottom: space.l }}>{existing ? "Edit demat" : "New demat"}</T>
        <View style={gap}><Segmented value={d.mine ? "me" : "them"} options={[["me", "Mine"], ["them", "Someone else's"]]} onChange={(k) => set({ mine: k === "me", name: k === "me" ? d.name || "Me" : d.name === "Me" ? "" : d.name })} /></View>
        <Field ref={first} testID="demat-name" label="Name" placeholder={d.mine ? "Me" : "Whose demat"} value={d.name} onChangeText={(name) => set({ name })} autoCapitalize="words" />
        <Field testID="demat-broker" label="Broker (optional)" placeholder="Zerodha, Groww" value={d.broker || ""} onChangeText={(broker) => set({ broker })} autoCapitalize="words" />
        {!d.mine ? (
          <View style={gap}>
            <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 4 }}>How the money goes</T>
            <Segmented value={d.route} options={[["block", "From my bank"], ["send", "I send it to them"]]} onChange={(route) => set({ route })} />
            <T v="footnote" c="label3" style={{ marginTop: 6, marginLeft: 4 }}>{d.route === "send" ? "They owe it back until it returns." : "It stays in your bank, only blocked, until shares are allotted."}</T>
          </View>
        ) : null}
        <AccountPicker testID="demat-bank" label="My bank" value={d.bank} accounts={banks} allowNew={false} onChange={(bank) => set({ bank })} />
        {!d.mine ? (
          <View style={{ marginTop: space.l }}>
            <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 4 }}>What they keep of the profit</T>
            <View style={gap}><Segmented value={d.cutIn || "percent"} options={[["percent", "Percent"], ["amount", "Fixed amount"]]} onChange={(cutIn) => set({ cutIn })} /></View>
            <Field testID="demat-cut" label={d.cutIn === "amount" ? "Amount for each application" : "Percent"} placeholder="0" keyboardType="decimal-pad" value={cut} onChangeText={setCut} />
          </View>
        ) : null}
        {existing ? <Button title="Remove demat" kind="danger" icon="trash" small style={{ alignSelf: "flex-start", marginTop: space.l }} onPress={async () => { await removeDemat(existing.id).catch(() => {}); toast("Removed. Past IPOs stay."); router.back(); }} /> : null}
      </SheetScroll>
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: insets.bottom + space.s, backgroundColor: t.bg }}>
          <Button testID="demat-save" title="Save" disabled={busy} onPress={save} />
        </View>
      </KeyboardStickyView>
    </View>
  );
}
