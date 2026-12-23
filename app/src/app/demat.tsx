// A demat you apply from: whose it is, how the money goes, and what they keep of the profit.
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AccountPicker } from "../features/AccountPicker";
import { friendlyError } from "../lib/errors";
import { useAccounts, useCards, useSettings } from "../lib/hooks";
import { dematIds, dematWord, idsProblem, peopleFor, walletPan, type Demat } from "../lib/ipo";
import { verifyUser } from "../lib/biometric";
import { removeDemat, saveDemat } from "../lib/ipoStore";
import { isLiquid } from "../lib/money";
import { inIndia } from "../lib/currency";
import { Button, Chip, Field, Segmented, T, haptic } from "../ui/kit";
import { SheetScroll } from "../ui/SheetScroll";
import { toast } from "../ui/toast";
import { space, useTheme } from "../ui/theme";

export default function DematSheet() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id, page } = useLocalSearchParams<{ id?: string; page?: string }>();
  const accounts = useAccounts();
  const saved = useSettings().demats || [];
  const existing = saved.find((d) => d.id === id);
  const cards = useCards();
  const from = accounts.find((a) => a.id === page);
  const banks = accounts.filter((a) => a.kind === "bank" || (isLiquid(a) && a.kind !== "cash"));
  const [d, setD] = useState<Demat>(existing || (from ? { id: "", name: from.name, page: from.id, mine: false, route: "send", bank: saved.find((x) => !x.mine)?.bank || saved[0]?.bank || banks[0]?.id } : { id: "", name: saved.some((x) => x.mine) ? "" : "Me", mine: !saved.some((x) => x.mine), route: "block", bank: saved[0]?.bank || banks[0]?.id }));
  const [cut, setCut] = useState(String(existing?.cut || ""));
  const [busy, setBusy] = useState(false);
  // Saved numbers stay hidden until the fingerprint or PIN; a person without any can be filled in at once.
  const [open, setOpen] = useState(!existing?.ids);
  const first = useRef<any>(null);
  // Said right above Save: a toast would sit behind the keyboard.
  const [wrong, setWrong] = useState("");
  const set = (p: Partial<Demat>) => setD((x) => ({ ...x, ...p }));
  // Someone already in the khata is picked, not typed again: their page and money stay one.
  const people = d.mine || existing || d.page ? [] : peopleFor(accounts, saved, d.name).slice(0, 8);
  const panInWallet = open && inIndia() && !d.ids?.pan ? walletPan(cards, d.name) : undefined;
  const save = async () => {
    if (busy) return;
    setWrong("");
    const stop = (why: string) => { haptic.light(); setWrong(why); };
    if (!d.name.trim()) return stop(`Whose ${dematWord()} is it?`);
    const same = (x?: string) => (x || "").trim().toLowerCase();
    if (saved.some((x) => x.id !== d.id && x.mine === d.mine && same(x.name) === same(d.name) && same(x.broker) === same(d.broker))) return stop(`${d.name.trim()} is already saved. Add a broker if this is another one.`);
    if (!d.bank) return stop("Pick the bank your money leaves from. Add one in Khata first.");
    const share = parseFloat(cut) || 0;
    if (d.cutIn !== "amount" && share > 100) return stop("A share is at most 100%.");
    const typo = open && idsProblem(d.ids);
    if (typo) return stop(typo);
    setBusy(true);
    try {
      const kept = await saveDemat(d.mine ? { ...d, route: "block", cut: undefined, cutIn: undefined } : { ...d, cut: share || undefined });
      haptic.success();
      router.back();
      if (from && !existing) toast(`${kept.name} is ready for IPOs`, { action: { label: "New IPO", run: () => router.push({ pathname: "/ipo-edit", params: { demat: kept.id } }) } });
    } catch (e) {
      setBusy(false);
      toast(friendlyError(e, "Could not save. Try again."), { error: true });
    }
  };
  const gap = { marginBottom: space.m };
  const idField = (x: ReturnType<typeof dematIds>[number]) => (
    <Field key={x.key} testID={`demat-${x.key}`} label={`${x.label} (optional)`} placeholder={x.hint} value={d.ids?.[x.key] || ""} onChangeText={(s) => setD((y) => ({ ...y, ids: { ...y.ids, [x.key]: s } }))}
      autoCapitalize={x.key === "pan" || x.key === "demat" ? "characters" : "none"} keyboardType={x.key === "account" ? "number-pad" : x.key === "upi" ? "email-address" : "default"} autoCorrect={false} autoComplete="off" importantForAutofill="no" />
  );
  return (
    <View style={{ flex: 1 }}>
      <SheetScroll focus={!existing && !from && !d.mine && first} style={{ flex: 1 }} contentContainerStyle={{ padding: space.l, paddingTop: 24 }}>
        <T v="title3" style={{ marginBottom: space.l }}>{existing ? `Edit ${dematWord()}` : `New ${dematWord()}`}</T>
        <View style={gap}><Segmented value={d.mine ? "me" : "them"} options={[["me", "Mine"], ["them", "Someone else's"]]} onChange={(k) => set({ mine: k === "me", name: k === "me" ? d.name || "Me" : d.name === "Me" ? "" : d.name })} /></View>
        <Field ref={first} testID="demat-name" label="Name" placeholder={d.mine ? "Me" : "Whose is it"} value={d.name} onChangeText={(name) => set(existing ? { name } : { name, page: undefined })} autoCapitalize="words" />
        {people.length ? (
          <View style={{ ...gap, marginTop: -4 }}>
            <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 4 }}>From your khata</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{people.map((a) => <Chip key={a.id} testID={`demat-person-${a.name}`} icon="person" label={a.name} onPress={() => set({ name: a.name, page: a.id })} />)}</View>
          </View>
        ) : null}
        <Field testID="demat-broker" label="Broker (optional)" placeholder={inIndia() ? "Zerodha, Groww" : ""} value={d.broker || ""} onChangeText={(broker) => set({ broker })} autoCapitalize="words" />
        {open ? dematIds().slice(0, 1).map(idField) : (
          <Button testID="demat-ids-show" title={`Show ${dematIds().filter((x) => existing?.ids?.[x.key]).map((x) => x.label).join(", ")}`} icon="eye" kind="secondary" small style={{ alignSelf: "flex-start", marginBottom: space.m }}
            onPress={async () => { if (await verifyUser("Show the details")) setOpen(true); }} />
        )}
        {panInWallet ? <Button testID="demat-pan-wallet" title="Use the PAN in Wallet" icon="card" kind="secondary" small style={{ alignSelf: "flex-start", marginBottom: space.m }}
          onPress={async () => { if (await verifyUser("Use the PAN")) setD((y) => ({ ...y, ids: { ...y.ids, pan: panInWallet } })); }} /> : null}
        {!d.mine ? (
          <View style={gap}>
            <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 4 }}>How the money goes</T>
            <Segmented value={d.route} options={[["block", "From my bank"], ["send", "I send it to them"]]} onChange={(route) => set({ route })} />
            <T v="footnote" c="label3" style={{ marginTop: 6, marginLeft: 4 }}>{d.route === "send" ? "They owe it back until it returns." : "Blocked in your bank until allotted."}</T>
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
        {open ? <View style={{ marginTop: space.l }}>{dematIds().slice(1).map(idField)}</View> : null}
        {existing ? <Button title="Remove" kind="danger" icon="trash" small style={{ alignSelf: "flex-start", marginTop: space.l }} onPress={async () => { await removeDemat(existing.id).catch(() => {}); toast("Removed. Past IPOs stay.", { action: { label: "Undo", run: () => { saveDemat(existing).catch(() => {}); } } }); router.back(); }} /> : null}
      </SheetScroll>
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: insets.bottom + space.s, backgroundColor: t.bg }}>
          {wrong ? <T testID="demat-wrong" v="footnote" c="red" center style={{ marginBottom: 8 }}>{wrong}</T> : null}
          <Button testID="demat-save" title="Save" disabled={busy} onPress={save} />
        </View>
      </KeyboardStickyView>
    </View>
  );
}
