// Add or edit one entry.
import { SheetScroll } from "../ui/SheetScroll";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAccounts, saveProposals } from "../lib/hooks";
import { addDays, EXPENSE_CATEGORIES, INCOME_CATEGORIES, nowTime, today, Txn, TxnKind } from "../lib/money";
import { parseAmount } from "../lib/parse";
import { loadPhoto, useVault } from "../lib/vault";
import { useDraft } from "../lib/draft";
import { AccountPicker } from "../features/AccountPicker";
import { SplitBox, SplitToggle, splitStateOf, splitsFor, type SplitState } from "../features/SplitBox";
import { dayTitle } from "../features/tabs/today";
import { CATEGORY_ICON } from "../ui/Icon";
import { Button, Chip, IconButton, Segmented, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { font, radius, space, useTheme } from "../ui/theme";

const REPEAT_LABEL = { never: "Once", month: "Every month", week: "Every week" } as const;
const REPEAT_NEXT = { never: "month", month: "week", week: "never" } as const;

export default function EntrySheet() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { id, kind, note, amount } = useLocalSearchParams<{ id?: string; kind?: TxnKind; note?: string; amount?: string }>();
  const existing = useVault((s) => (id ? (s.data.txn[id] as unknown as Txn) : null));
  const amountRef = useRef<any>(null);
  const accounts = useAccounts();
  const day = useDraft((s) => s.day);
  const cash = accounts.find((a) => a.kind === "cash")?.id;
  const [d, setD] = useState<Partial<Txn>>(
    existing || { kind: kind || "expense", from: kind === "income" ? undefined : cash, to: kind === "income" ? cash : undefined, category: "Other", date: day, note: note || "", amount: Number(amount) || 0 },
  );
  const [photo, setPhoto] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const [repeat, setRepeat] = useState<"never" | "month" | "week">("never");
  // Split with people (Spent only): their shares go on their pages, my share is the spending.
  const [split, setSplit] = useState<SplitState>(() => splitStateOf(existing?.splits));
  const [splitOn, setSplitOn] = useState(!!existing?.splits?.length);
  useEffect(() => {
    if (existing?.photoId) loadPhoto(existing.photoId).then(setPhoto);
  }, [existing?.photoId]);
  const set = (p: Partial<Txn>) => setD((x) => ({ ...x, ...p }));
  const cats = d.kind === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const parts = splitOn && d.kind === "expense" ? splitsFor(split, d.amount || 0) : [];
  const splitOk = parts.reduce((s, p) => s + p.amount, 0) <= (d.amount || 0) + 0.001;
  const valid = splitOk && (d.amount || 0) > 0 && (d.kind === "income" ? !!d.to : d.kind === "expense" ? !!d.from : !!d.from && !!d.to && d.from !== d.to);

  const save = async () => {
    const clean = { ...d, from: d.kind === "income" ? undefined : d.from, to: d.kind === "expense" ? undefined : d.to, category: d.kind === "transfer" ? undefined : d.category, splits: parts.length ? parts : undefined };
    if (existing) {
      if (clean.from?.startsWith("new:") || clean.to?.startsWith("new:")) {
        await useVault.getState().remove("txn", existing.id, { forever: true }); // replaced by the saved copy
        await saveProposals([{ ...(clean as any), confidence: "high", text: "" }], existing.source || "manual");
      } else await useVault.getState().put("txn", clean as any);
      toast("Saved");
    } else {
      const [saved] = await saveProposals([{ ...(clean as any), time: d.date === today() ? nowTime() : undefined, confidence: "high", text: "" }], "manual");
      if (repeat !== "never") {
        const dt = new Date(d.date + "T00:00:00");
        await useVault.getState().put("recurring", {
          kind: saved.kind, amount: saved.amount, from: saved.from, to: saved.to, category: saved.category, note: saved.note || "",
          every: repeat, day: repeat === "month" ? dt.getDate() : dt.getDay(), start: d.date!, last: d.date!,
        } as any);
      }
      toast(repeat === "never" ? "Added" : "Added. Kozu will ask again next time.");
    }
    haptic.success();
    router.back();
  };

  return (
    <View style={{ flex: 1 }}>
      <SheetScroll focus={!existing && amountRef} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.l, paddingTop: 28, paddingBottom: insets.bottom + 130 }}>
        <Segmented<TxnKind> value={d.kind!} options={[["expense", "Spent"], ["income", "Got"], ["transfer", "Moved"]]}
          onChange={(k) => set({ kind: k, category: k === "transfer" ? undefined : "Other", to: k === "income" ? d.to || d.from || cash : d.to, from: k === "income" ? undefined : d.from || cash })} />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: space.xxl, gap: 6 }}>
          <T style={{ fontFamily: font.semibold, fontSize: 34, color: t.label2 }}>₹</T>
          <TextInput
            testID="entry-amount"
            ref={amountRef}
            keyboardType="decimal-pad"
            defaultValue={d.amount ? String(d.amount) : ""}
            onChangeText={(s) => set({ amount: parseAmount(s)?.value || 0 })}
            placeholder="0"
            placeholderTextColor={t.label3}
            style={{ minWidth: 80, fontFamily: font.bold, fontSize: 52, color: t.label, padding: 0, fontVariant: ["tabular-nums"], letterSpacing: -1.5 }}
          />
        </View>
        {d.kind !== "income" ? <AccountPicker testID="entry-from" label={d.kind === "transfer" ? "From" : "Paid from"} value={d.from} accounts={accounts} onChange={(x) => set({ from: x })} /> : null}
        {d.kind !== "expense" ? <AccountPicker testID="entry-to" label={d.kind === "transfer" ? "To" : "Into"} value={d.to} accounts={accounts} onChange={(x) => set({ to: x })} /> : null}
        {d.kind !== "transfer" ? (
          <View style={{ marginTop: space.l }}>
            <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 2 }}>Category</T>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {cats.map(([name]) => <Chip key={name} label={name} icon={CATEGORY_ICON[name]} active={d.category === name} onPress={() => set({ category: name })} />)}
            </View>
          </View>
        ) : null}
        {d.kind === "expense" ? (
          <View style={{ marginTop: space.l }}>
            <SplitToggle on={splitOn} onPress={() => setSplitOn(!splitOn)} />
            {splitOn ? <SplitBox value={split} onChange={setSplit} accounts={accounts} amount={d.amount || 0} /> : null}
          </View>
        ) : null}
        <View style={{ marginTop: space.l, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <IconButton icon="left" label="Day before" size={36} onPress={() => set({ date: addDays(d.date!, -1) })} />
          <T v="callout" style={{ flex: 1, textAlign: "center" }}>{dayTitle(d.date!)}</T>
          <IconButton icon="right" label="Day after" size={36} onPress={() => d.date! < today() && set({ date: addDays(d.date!, 1) })} />
        </View>
        {!existing ? (
          <View style={{ flexDirection: "row", justifyContent: "center", marginTop: space.s }}>
            <Chip testID="repeat" label={REPEAT_LABEL[repeat]} icon="repeat" active={repeat !== "never"}
              onPress={() => { haptic.tap(); setRepeat(REPEAT_NEXT[repeat]); }} />
          </View>
        ) : null}
        <TextInput
          testID="entry-note"
          defaultValue={d.note}
          onChangeText={(s) => set({ note: s })}
          placeholder="Note"
          placeholderTextColor={t.label3}
          style={{ marginTop: space.l, height: 50, borderRadius: radius.m, backgroundColor: t.surface, paddingHorizontal: 16, color: t.label, fontFamily: font.regular, fontSize: 17 }}
        />
        {photo ? <Image source={{ uri: photo }} style={{ marginTop: space.l, height: 240, borderRadius: radius.l }} contentFit="cover" /> : null}
        {existing?.rev?.length ? (
          <View testID="entry-history" style={{ marginTop: space.l, padding: space.m, borderRadius: radius.l, backgroundColor: t.surface, gap: 6 }}>
            <T v="caption" c="label2">Edited {existing.rev.length} time{existing.rev.length === 1 ? "" : "s"}. Before:</T>
            {existing.rev.slice().reverse().slice(0, 5).map((r, i) => (
              <T key={i} v="footnote" c="label2">
                {new Date(r.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })} · ₹{r.amount.toLocaleString("en-IN")}{r.category ? ` · ${r.category}` : ""}{r.note ? ` · ${r.note}` : ""}{r.date !== existing.date ? ` · ${r.date}` : ""}
              </T>
            ))}
          </View>
        ) : null}
        {existing ? (
          <Button title={confirmDel ? "Tap again to delete" : "Delete entry"} kind="danger" icon="trash" small style={{ alignSelf: "flex-start", marginTop: space.xl }}
            onPress={async () => {
              if (!confirmDel) return setConfirmDel(true);
              const copy = { ...existing };
              await useVault.getState().remove("txn", existing.id);
              toast("Deleted", { action: { label: "Undo", run: () => useVault.getState().put("txn", copy as any) } });
              router.back();
            }} />
        ) : null}
      </SheetScroll>
      <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: space.l, paddingBottom: insets.bottom + space.l, backgroundColor: t.bg }}>
        <Button testID="entry-save" title={existing ? "Save" : "Add"} disabled={!valid} onPress={save} />
      </View>
    </View>
  );
}
