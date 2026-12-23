// New page or edit one: a place (cash, bank, UPI, card...) or a party (person, business).
import { SheetScroll } from "../ui/SheetScroll";
import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccounts, useTxns } from "../lib/hooks";
import { Account, KINDS, Kind, today } from "../lib/money";
import { useVault } from "../lib/vault";
import { cardForKind } from "../lib/link";
import { useTabs } from "../lib/tabs";
import { Icon, KIND_ICON } from "../ui/Icon";
import { Fold } from "../ui/glassy";
import { Toggle, Button, Field, Press, T, haptic, useHomeCurrency } from "../ui/kit";
import { FillBox } from "../features/FillBox";
import { CurrencyPicker } from "../features/CurrencyPicker";
import { DateField } from "../ui/DateField";
import { toast } from "../ui/toast";
import { radius, space, useTheme } from "../ui/theme";

export default function PageEdit() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const accounts = useAccounts();
  const txns = useTxns();
  const existing = accounts.find((a) => a.id === id);
  const nameRef = useRef<any>(null);
  const [d, setD] = useState<Partial<Account>>(existing || { kind: "bank", name: "", opening: 0, openingDate: today() });
  const [del, setDel] = useState(false);
  const [curOpen, setCurOpen] = useState(false);
  const homeCode = useHomeCurrency();
  const set = (p: Partial<Account>) => setD((x) => ({ ...x, ...p }));
  const [openTxt, setOpenTxt] = useState<string | null>(null); // "-", "1." while typing
  const used = existing ? txns.some((x) => x.from === existing.id || x.to === existing.id) : false;
  const party = d.kind === "person" || d.kind === "business";
  const save = async () => {
    await useVault.getState().put("account", { ...d, name: d.name!.trim(), opening: Number(d.opening) || 0 } as any);
    // A wallet card counted on this page follows its new kind (Card -> Bank shows it as a debit card, not credit).
    if (existing && d.kind && d.kind !== existing.kind) {
      const cards = Object.values(useVault.getState().data.card) as any[];
      for (const c of cards.filter((x) => x.accountId === existing.id)) {
        const next = cardForKind(c, d.kind);
        if (next !== c) await useVault.getState().put("card", next);
      }
    }
    haptic.success();
    toast(existing ? "Saved" : `${d.name} added`);
    router.back();
  };
  return (
    <View style={{ flex: 1 }}>
      <SheetScroll showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: 28, paddingBottom: 140 }}>
        <T v="title" style={{ marginBottom: space.l }}>{existing ? "Edit page" : "New page"}</T>
        {!existing ? <FillBox kind="page" placeholder="SBI bank with 20,000" onFill={(f) => { setOpenTxt(null); set({ ...(f.pageKind ? { kind: f.pageKind } : {}), ...(f.name ? { name: f.name } : {}), ...(f.opening ? { opening: f.opening } : {}), ...(f.due ? { due: f.due } : {}) }); }} /> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: space.l }}>
          {KINDS.map((k) => (
            <Press key={k.id} onPress={() => { haptic.tap(); set({ kind: k.id as Kind }); }}
              style={{ width: "31.5%", paddingVertical: 14, borderRadius: radius.m, alignItems: "center", gap: 6, backgroundColor: d.kind === k.id ? k.tint + "26" : t.surface, borderWidth: 1.5, borderColor: d.kind === k.id ? k.tint : "transparent" }}>
              <Icon name={KIND_ICON[k.id]} size={22} color={k.tint} />
              <T v="caption" c={d.kind === k.id ? "label" : "label2"}>{k.label}</T>
            </Press>
          ))}
        </View>
        <Field testID="page-name" label="Name" placeholder={party ? "Rahul" : "SBI savings"} value={d.name} onChangeText={(s) => set({ name: s })} ref={nameRef} />
        <Field label={party ? "They owe you (minus if you owe them)" : d.kind === "card" || d.kind === "loan" ? "Owed now (as a minus)" : "Balance now"} keyboardType="numbers-and-punctuation" placeholder="0"
          value={openTxt ?? (d.opening ? String(d.opening) : "")} onChangeText={(s) => { const c = s.replace(/[^\d.-]/g, ""); setOpenTxt(c); set({ opening: Number(c) || 0 }); }} />
        {!party ? <Field label="Last 4 digits of card or account" placeholder="4521" keyboardType="number-pad" maxLength={4} value={d.last4 || ""} onChangeText={(s) => set({ last4: s.replace(/\D/g, "") })} /> : null}
        {party ? <DateField testID="page-due-field" label="Due date" value={d.due} onChange={(due) => set({ due: due || undefined })} /> : null}
        <Fold testID="page-more" title="More" open={!!(existing && (d.aliases || d.holder || d.phone || d.currency))}>
        <Field label="Other names" placeholder={party ? "rahul bhai, rahulbhai" : "state bank, sbi"} value={d.aliases || ""} onChangeText={(s) => set({ aliases: s })} autoCapitalize="none" />
        <Press testID="page-currency" accessibilityRole="button" accessibilityLabel="Currency" onPress={() => { haptic.tap(); setCurOpen(!curOpen); }}
          style={{ flexDirection: "row", alignItems: "center", minHeight: 44, marginBottom: space.s }}>
          <T v="callout" style={{ flex: 1 }}>Currency</T>
          <T v="callout" c="label2">{d.currency || homeCode}</T>
          <Icon name={curOpen ? "down" : "right"} size={16} color={t.label3} />
        </Press>
        {curOpen ? (
          <View style={{ marginBottom: space.m }}>
            <CurrencyPicker value={d.currency || homeCode} limit={20} testID="page-cur" onChange={(c) => { haptic.tap(); set({ currency: c === homeCode ? undefined : c }); setCurOpen(false); }} />
          </View>
        ) : null}
        {(d.kind === "cash" || d.kind === "bank" || d.kind === "wallet") ? (
          <View style={{ gap: space.s, marginBottom: space.m }}>
            {([["hideOnToday", "Hide on Today"], ["excludeFromTodayBalance", "Leave out of in-hand balance"]] as const).map(([key, label]) => (
              <View key={key} style={{ flexDirection: "row", alignItems: "center", minHeight: 44 }}>
                <T v="callout" style={{ flex: 1 }}>{label}</T>
                <Toggle label={label} value={!!d[key]} onValueChange={(enabled) => set({ [key]: enabled })} />
              </View>
            ))}
          </View>
        ) : null}
        {!party ? <Field label="Held by" placeholder="Me, Ammi, shop counter" value={d.holder || ""} onChangeText={(s) => set({ holder: s })} /> : <Field label="Phone" keyboardType="phone-pad" value={d.phone || ""} onChangeText={(s) => set({ phone: s })} />}
        </Fold>
        {existing ? (
          <View style={{ flexDirection: "row", gap: 10, marginTop: space.m }}>
            <Button title={d.archived ? "Unhide" : "Hide page"} kind="secondary" small onPress={() => set({ archived: !d.archived })} />
            {!used ? (
              <Button title={del ? "Tap again to delete" : "Delete"} kind="danger" small onPress={async () => {
                if (!del) return setDel(true);
                await useVault.getState().remove("account", existing.id);
                { router.dismissTo("/"); useTabs.getState().go(1); }
              }} />
            ) : null}
          </View>
        ) : null}
      </SheetScroll>
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: space.l, paddingBottom: insets.bottom + space.l, backgroundColor: t.bg }}>
        <Button testID="page-save" title={existing ? "Save" : "Add page"} disabled={!d.name?.trim()} onPress={save} />
      </View>
    </View>
  );
}
