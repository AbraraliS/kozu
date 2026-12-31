// Fill or fix a wallet item: live card preview, finish, fields, photos and barcode.
import { PhotoViewer } from "../ui/PhotoViewer";
import { Image } from "expo-image";
import { router, useLocalSearchParams } from "expo-router";
import { ownerOf, useWalletFolder } from "../lib/tabs";
import { isParty } from "../lib/money";
import { useAccounts } from "../lib/hooks";
import { useEffect, useRef, useState } from "react";
import { verifyUser } from "../lib/biometric";
import { ScrollView, useWindowDimensions, View } from "react-native";
import { SheetScroll } from "../ui/SheetScroll";
import { KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { STYLES, finishOf, typeOf, luhnOk, network, verhoeffOk, CARD_TYPES, EXTRA_PRESETS, type Extra, isSecretType, typeExpiry, typeNumber } from "../lib/cards";
import { friendlyError } from "../lib/errors";
import { makePassword } from "../lib/crypto";
import { groupKey, groupLabel, groupOf, strength, withHistory } from "../lib/bin";
import { useCards } from "../lib/hooks";
import { jpegBase64, readQr, scanDocuments } from "../lib/capture";
import { useBalances, type Card } from "../lib/hooks";
import { amountLabel, fromBalance, linkKind, linkPlan } from "../lib/link";
import { kindOf, today } from "../lib/money";
import { loadPhoto, savePhoto, useVault, deletePhoto } from "../lib/vault";
import { useCardDraft } from "./card-new";
import { useQrResult } from "./qr";
import { Icon } from "../ui/Icon";
import { Toggle, Button, Chip, Field, IconButton, Press, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { Page } from "../ui/Page";
import { radius, space, useTheme } from "../ui/theme";
import { DateField } from "../ui/DateField";
import { WalletCard } from "../ui/WalletCard";

/** The edit form shows every value unmasked, so opening it (also by a kosh:// link) needs the second check. */
export default function CardEditGate() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [ok, setOk] = useState(!id);
  useEffect(() => { if (id) verifyUser("Edit this item").then((y) => (y ? setOk(true) : router.back())); }, [id]);
  return ok ? <CardEdit /> : null;
}

function CardEdit() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { id, type: newType } = useLocalSearchParams<{ id?: string; type?: string }>();
  const existing = useVault((s) => (id ? (s.data.card[id] as Card) : null));
  const draft = useCardDraft((s) => s.d);
  const [c, setC] = useState<Partial<Card>>(() => existing || { cardType: draft?.cardType || newType || "other", ...(draft?.fields || {}), barcode: draft?.barcode, owner: useWalletFolder.getState().folder || undefined });
  const [newPhotos, setNewPhotos] = useState<string[]>(draft && !existing ? draft.photos : []);
  const [viewing, setViewing] = useState<number | null>(null);
  const [oldPhotos, setOldPhotos] = useState<{ id: string; uri: string }[]>([]);
  const found = new Set(existing ? [] : draft?.found || []);
  const qr = useQrResult((s) => s.r);
  const ty = typeOf(c.cardType);
  // Count this card in my money (bank account, credit card, debit or prepaid card).
  const { accounts, bal } = useBalances();
  const lk = linkKind(c as any);
  const linked = accounts.find((a) => a.id === c.accountId);
  const [count, setCount] = useState(!!linked);
  const [pageId, setPageId] = useState<string | undefined>(linked?.id);
  const page = accounts.find((a) => a.id === pageId);
  const [amount, setAmount] = useState(linked && lk ? String(fromBalance(lk, bal[linked.id] || 0)) : "");
  // Its own page stays offered when the card changes kind (credit to debit): saving turns the page into the new kind.
  const sameKind = lk ? accounts.filter((a) => !a.archived && (a.kind === lk || a.id === linked?.id)) : [];

  useEffect(() => {
    (async () => {
      if (!existing?.photos) return;
      const list = [];
      for (const pid of existing.photos) {
        const uri = await loadPhoto(pid);
        if (uri) list.push({ id: pid, uri });
      }
      setOldPhotos(list);
    })();
  }, [existing?.id]);
  useEffect(() => {
    if (qr) {
      setC((x) => ({ ...x, barcode: qr }));
      useQrResult.getState().set(null);
    }
  }, [qr]);

  const set = (k: string, v: any) => setC((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const saving = useRef(false); // a second tap before the button greys must not save the card twice
  const save = async () => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try { await write(); } catch (e) { toast(friendlyError(e, "Could not save the card."), { error: true }); } finally { saving.current = false; setBusy(false); }
  };
  const write = async () => {
    const photos = [...oldPhotos.map((p) => p.id)];
    for (const b64 of newPhotos) photos.push(await savePhoto(b64, true)); // card photos never sync
    let accountId: string | undefined = count ? c.accountId : undefined;
    if (count && lk) {
      const plan = linkPlan(c as any, { account: page, current: page ? bal[page.id] || 0 : 0, amount: Number(amount.replace(/,/g, "")) || 0, day: today() });
      const acc = await useVault.getState().put("account", plan.account as any);
      accountId = acc.id;
      if (plan.fix) await useVault.getState().put("txn", plan.fix as any);
    }
    // Changed passwords and PINs keep their old values (shown under Password history on the card page).
    await useVault.getState().put("card", withHistory(existing as any, { ...c, accountId, photos, usedAt: Date.now() }, ty.fields) as any);
    useCardDraft.getState().set(null);
    haptic.success();
    toast(existing ? "Saved" : "Added to wallet");
    router.back();
  };

  const warn = (k: string) => {
    const v = String((c as any)[k] || "");
    if (!v) return "";
    if (c.cardType === "payment" && k === "number" && v.replace(/\D/g, "").length >= 12 && !luhnOk(v)) return "This number doesn't pass the card check. Look again.";
    if (c.cardType === "aadhaar" && k === "number" && v.replace(/\D/g, "").length === 12 && !verhoeffOk(v)) return "This Aadhaar number doesn't pass the check. Look again.";
    if (c.cardType === "pan" && k === "number" && !/^[A-Z]{5}\d{4}[A-Z]$/.test(v)) return "PAN looks like ABCDE1234F.";
    return "";
  };

  return (
    <Page>
      <View style={{ flexDirection: "row", alignItems: "center", paddingTop: insets.top + 8, paddingHorizontal: space.l, paddingBottom: 8, gap: 12 }}>
        <IconButton icon="close" label="Cancel" onPress={() => router.back()} />
        <T v="headline" style={{ flex: 1, textAlign: "center", marginRight: 40 }}>{existing ? "Edit" : ty.label}</T>
      </View>
      <SheetScroll bottomOffset={24} contentContainerStyle={{ padding: space.l, paddingBottom: space.xl }}>
        {!isSecretType(c.cardType) ? <WalletCard c={c} width={width - space.l * 2} reveal /> : null}
        {found.size ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: space.m, padding: 12, borderRadius: radius.m, backgroundColor: t.accentSoft }}>
            <Icon name="ask" size={18} color={t.accent} />
            <T v="footnote" style={{ flex: 1 }}>Filled {found.size} {found.size === 1 ? "field" : "fields"} from the scan. Check them once.</T>
          </View>
        ) : null}
        {/* The type can be changed later too (a bank card that is really a savings account): fields with the same name carry over. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ marginTop: space.l }}>
          {CARD_TYPES.filter((x) => (x.group === "secret") === isSecretType(c.cardType)).map((x) => <Chip key={x.id} testID={`type-${x.id}`} label={x.label} active={c.cardType === x.id} onPress={() => set("cardType", x.id)} />)}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 4 }} style={{ marginTop: space.l, marginBottom: space.l, display: isSecretType(c.cardType) ? "none" : "flex" }}>
          {Object.entries(STYLES).map(([k, s]) => (
            <Press key={k} onPress={() => { haptic.tap(); set("style", k); }} accessibilityLabel={`Finish ${k}`}
              style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: s.c, borderWidth: 3, borderColor: finishOf(c, ty.style) === k ? t.accent : t.sep }} />
          ))}
        </ScrollView>
        {ty.fields.map((f) => (
          <View key={f.key}>
            {f.options ? (
              <View style={{ marginBottom: space.m }}>
                <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 4 }}>{f.label}</T>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {f.options.map((o) => <Chip key={o} label={o} active={(c as any)[f.key] === o} onPress={() => set(f.key, (c as any)[f.key] === o ? "" : o)} />)}
                </View>
              </View>
            ) : f.date && /^(\d{4}-\d{2}-\d{2})?$/.test(String((c as any)[f.key] || "")) ? (
              // Picked, not typed. A date written another way (from a scan) stays as text, so nothing is lost.
              <DateField testID={`f-${f.key}`} label={f.label + (found.has(f.key) ? "  ·  scanned" : "")} value={String((c as any)[f.key] || "")} onChange={(v) => set(f.key, v)} />
            ) : (
              <Field
                testID={`f-${f.key}`}
                label={f.label + (found.has(f.key) ? "  ·  scanned" : "")}
                placeholder={f.placeholder || (f.date ? "YYYY-MM-DD" : "")}
                value={String((c as any)[f.key] || "")}
                onChangeText={(v) => set(f.key, f.upper ? v.toUpperCase() : f.mask ? typeNumber(v, String((c as any)[f.key] || "")) : f.key === "expiry" && c.cardType === "payment" ? typeExpiry(v, String((c as any)[f.key] || "")) : v)}
                keyboardType={f.mask || (f.key === "expiry" && c.cardType === "payment") || (f.numeric && /number|pin|cvv|mobile|helpline|vid|day/i.test(f.key)) ? "number-pad" : f.numeric ? "decimal-pad" : "default"}
                autoCapitalize={f.upper ? "characters" : f.key === "holder" || f.key === "bank" ? "words" : "none"}
                secureTextEntry={f.secret}
                multiline={f.multiline}
              />
            )}
            {/^(password|txnPassword)$/.test(f.key) && (c as any)[f.key] ? <Strength pw={String((c as any)[f.key])} /> : null}
            {/^(password|txnPassword)$/.test(f.key) ? (
              <Press testID={`gen-${f.key}`} onPress={() => { haptic.light(); set(f.key, makePassword(18)); toast("Strong password made. Save to keep it."); }} scaleTo={0.95}
                style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: t.accentSoft, marginTop: -4, marginBottom: 12 }}>
                <Icon name="bolt" size={15} color={t.accent} />
                <T v="label" c="accent">Make a strong password</T>
              </Press>
            ) : null}
            {warn(f.key) ? <T v="footnote" c="orange" style={{ marginTop: -6, marginBottom: 10, marginLeft: 4 }}>{warn(f.key)}</T> : null}
            {f.key === "number" && c.cardType === "payment" && network(c.number) ? <T v="footnote" c="label2" style={{ marginTop: -6, marginBottom: 10, marginLeft: 4 }}>{network(c.number)}</T> : null}
          </View>
        ))}
        <OwnerPick value={String((c as any).owner || "")} onChange={(o) => set("owner", o || undefined)} />
        <GroupPick value={(c as any).group || ""} guess={groupKey(c as any) === "other" ? "" : groupLabel(groupKey(c as any), [])} onChange={(g) => set("group", g)} />
        <Extras value={((c as any).extra || []) as Extra[]} onChange={(x) => set("extra", x)} />
        {lk ? (
          <View style={{ marginTop: space.s, marginBottom: space.l, borderRadius: radius.l, backgroundColor: t.surface, padding: space.l, gap: space.m }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Icon name={lk === "card" ? "card" : lk === "wallet" ? "upi" : "bank"} size={22} color={t.accent} weight="duotone" />
              <View style={{ flex: 1 }}>
                <T v="callout">Count in my money</T>
                <T v="footnote" c="label2">{lk === "card" ? "Shows what you owe on Today and Khata" : "Adds it to what you hold"}</T>
              </View>
              <Toggle testID="count-switch" value={count} onValueChange={(v) => { haptic.tap(); setCount(v); }} />
            </View>
            {count ? (
              <>
                {sameKind.length ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    <Chip label="New page" active={!pageId} onPress={() => { setPageId(undefined); setAmount(""); }} />
                    {sameKind.map((a) => (
                      <Chip key={a.id} label={a.name + (a.last4 ? ` ·${a.last4}` : "")} active={pageId === a.id}
                        onPress={() => { setPageId(a.id); setAmount(String(fromBalance(lk, bal[a.id] || 0))); }} />
                    ))}
                  </View>
                ) : null}
                <Field testID="count-amount" label={amountLabel(lk)} placeholder="0" value={amount} onChangeText={(v) => setAmount(v.replace(/[^\d.,]/g, ""))} keyboardType="decimal-pad" />
                <T v="footnote" c="label3" style={{ marginTop: -8 }}>{page ? `Changing it books a balance fix on ${page.name}.` : `Makes a ${kindOf(lk).label.toLowerCase()} page.`}</T>
              </>
            ) : null}
          </View>
        ) : null}
        <Field label="Note" value={c.note || ""} onChangeText={(v) => set("note", v)} multiline />

        <T v="title3" style={{ marginTop: space.l, marginBottom: space.s }}>Photos</T>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {oldPhotos.map((p, i) => (
            <Thumb key={p.id} uri={p.uri} onOpen={() => setViewing(i)} onRemove={() => { useVault.getState().binPhoto(p.id, "card", id, 0); setOldPhotos((x) => x.filter((y) => y.id !== p.id)); }} />
          ))}
          {newPhotos.map((b, i) => (
            <Thumb key={i} uri={`data:image/jpeg;base64,${b}`} onOpen={() => setViewing(oldPhotos.length + i)} onRemove={() => setNewPhotos((x) => x.filter((_, j) => j !== i))} />
          ))}
          <Press onPress={async () => {
            const uris = await scanDocuments(2).catch(() => []);
            const b = await Promise.all(uris.map((u) => jpegBase64(u, 1400, 0.85)));
            setNewPhotos((x) => [...x, ...b]);
            if (!c.barcode) for (const u of uris) { const q = await readQr(u); if (q) { set("barcode", q); break; } }
          }} style={{ width: 120, height: 76, borderRadius: radius.m, backgroundColor: t.fill, alignItems: "center", justifyContent: "center" }}>
            <Icon name="camera" size={24} color={t.label2} />
          </Press>
        </ScrollView>

        <T v="title3" style={{ marginTop: space.xl, marginBottom: space.s }}>Barcode</T>
        {c.barcode ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <T v="sub" c="label2" style={{ flex: 1 }} lines={1}>{c.barcode.format.toUpperCase()} · {c.barcode.value}</T>
            <Button title="Remove" kind="secondary" small onPress={() => set("barcode", undefined)} />
          </View>
        ) : (
          <Button title="Scan barcode or QR" kind="secondary" icon="qr" small style={{ alignSelf: "flex-start" }} onPress={() => router.push({ pathname: "/qr", params: { mode: "pick" } })} />
        )}
      </SheetScroll>
      {/* Save sits at the bottom, by the thumb, like every other sheet; it rides above the keyboard. */}
      <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom }}>
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: insets.bottom + space.s, backgroundColor: t.bg }}>
          <Button testID="card-save" title={existing ? "Save" : "Add to wallet"} onPress={save} loading={busy} />
        </View>
      </KeyboardStickyView>
      {viewing !== null ? (
        <PhotoViewer photos={[...oldPhotos.map((p) => p.uri), ...newPhotos.map((b) => `data:image/jpeg;base64,${b}`)]} start={viewing}
          title={c.bank || c.title || ty.label} onClose={() => setViewing(null)} />
      ) : null}
    </Page>
  );
}

function Thumb({ uri, onRemove, onOpen }: { uri: string; onRemove: () => void; onOpen: () => void }) {
  return (
    <View>
      <Press onPress={onOpen} scaleTo={0.97} accessibilityLabel="See photo">
        <Image source={{ uri }} style={{ width: 120, height: 76, borderRadius: radius.m }} contentFit="cover" />
      </Press>
      <View style={{ position: "absolute", top: 4, right: 4 }}>
        <IconButton icon="close" label="Remove photo" size={26} onPress={onRemove} bg="rgba(0,0,0,0.6)" tint="#fff" />
      </View>
    </View>
  );
}

/** More details on any item: email, mobile, PINs, customer ID or anything with your own label.
 *  Secret ones are typed hidden and shown hidden on the card page. */
function Extras({ value, onChange }: { value: Extra[]; onChange: (x: Extra[]) => void }) {
  const t = useTheme();
  const used = new Set(value.map((x) => x.label));
  const upd = (i: number, p: Partial<Extra>) => onChange(value.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <View style={{ marginTop: space.s, marginBottom: space.l }}>
      <T v="headline" style={{ marginLeft: 4, marginBottom: 8 }}>More details</T>
      {value.map((x, i) => (
        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ flex: 1 }}>
            <Field testID={`x-${i}`} label={x.label} value={x.value} secureTextEntry={x.secret} autoCapitalize="none"
              keyboardType={/pin|mobile/i.test(x.label) ? "number-pad" : "default"} onChangeText={(v) => upd(i, { value: v })} />
          </View>
          <IconButton icon={x.secret ? "lock" : "eye"} label={x.secret ? "Secret (hidden)" : "Shown"} size={40} tint={x.secret ? t.accent : t.label2} onPress={() => upd(i, { secret: !x.secret })} />
          <IconButton icon="close" label={`Remove ${x.label}`} size={40} tint={t.label2} onPress={() => onChange(value.filter((_, j) => j !== i))} />
        </View>
      ))}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {EXTRA_PRESETS.filter((p) => !used.has(p.label)).map((p) => (
          <Chip key={p.label} label={p.label} icon="add" onPress={() => { haptic.tap(); onChange([...value, { label: p.label, value: "", secret: p.secret }]); }} />
        ))}
        <Chip label="Custom" icon="edit" onPress={() => { haptic.tap(); onChange([...value, { label: `Detail ${value.length + 1}`, value: "" }]); }} />
      </View>
    </View>
  );
}

/** A four-step strength bar under a password. */
function Strength({ pw }: { pw: string }) {
  const t = useTheme();
  const s = strength(pw);
  const color = [t.red, t.red, t.orange, t.green, t.green][s];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: -6, marginBottom: 8, marginLeft: 4 }}>
      {[1, 2, 3, 4].map((i) => <View key={i} style={{ width: 28, height: 4, borderRadius: 2, backgroundColor: i <= s ? color : t.fill }} />)}
      <T v="caption" style={{ color }}>{["Very weak", "Weak", "Okay", "Strong", "Very strong"][s]}</T>
    </View>
  );
}

/** Group: keeps one bank's or one site's items together (SBI card, SBI account, SBI net banking...). */
function GroupPick({ value, guess, onChange }: { value: string; guess: string; onChange: (g: string) => void }) {
  const cards = useCards();
  const [typing, setTyping] = useState(false);
  const names = [...new Set(cards.filter((c) => groupOf(c as any)).map((c) => groupLabel(groupOf(c as any), cards as any)))].sort();
  const current = value || "";
  // The bank or site name is only offered as a chip; nothing joins a group until it is tapped.
  const offer = guess && !names.some((g) => g.toLowerCase() === guess.toLowerCase()) ? guess : "";
  return (
    <View style={{ marginTop: space.s, marginBottom: space.m }}>
      <T v="headline" style={{ marginLeft: 4, marginBottom: 4 }}>Group</T>
      <T v="footnote" c="label2" style={{ marginLeft: 4, marginBottom: 8 }}>{current ? `In ${current}` : "Optional. Keeps one bank's or site's things together"}</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
        {names.map((g) => <Chip key={g} label={g} active={current.toLowerCase() === g.toLowerCase()} onPress={() => onChange(current.toLowerCase() === g.toLowerCase() ? "" : g)} />)}
        {offer && !current ? <Chip testID="group-offer" icon="add" label={offer} onPress={() => onChange(offer)} /> : null}
        <Chip testID="group-new" icon="add" label="New group" active={typing} onPress={() => setTyping((x) => !x)} />
      </ScrollView>
      {typing ? <Field testID="group-name" label="Group name" placeholder="SBI, Office, Family..." value={current} onChangeText={onChange} autoFocus style={{ marginTop: 10 }} /> : null}
    </View>
  );
}

/** Whose it is: mine, or someone's (their own folder in the Wallet). Names from Khata people and earlier cards. */
function OwnerPick({ value, onChange }: { value: string; onChange: (o: string) => void }) {
  const cards = useCards();
  const accounts = useAccounts();
  const [typing, setTyping] = useState(false);
  const names = [...new Map([...cards.map((x) => ownerOf(x as any)), ...accounts.filter((a) => isParty(a) && a.kind === "person" && !a.archived).map((a) => a.name)]
    .filter(Boolean).map((n) => [n.toLowerCase(), n] as const)).values()].sort();
  const cur = value.trim();
  return (
    <View style={{ marginTop: space.s, marginBottom: space.m }}>
      <T v="headline" style={{ marginLeft: 4, marginBottom: 4 }}>Whose</T>
      <T v="footnote" c="label2" style={{ marginLeft: 4, marginBottom: 8 }}>{cur ? `In ${cur}'s folder in the Wallet` : "Yours. Pick someone to keep it in their folder"}</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
        <Chip testID="owner-me" label="Mine" icon="person" active={!cur} onPress={() => { onChange(""); setTyping(false); }} />
        {names.map((n) => <Chip key={n} testID={`owner-${n}`} label={n} active={cur.toLowerCase() === n.toLowerCase()} onPress={() => onChange(n)} />)}
        <Chip testID="owner-new" icon="add" label="Someone else" active={typing} onPress={() => setTyping((x) => !x)} />
      </ScrollView>
      {typing ? <Field testID="owner-name" label="Their name" placeholder="Ammi, Bhai, Sara..." value={cur} onChangeText={onChange} autoFocus autoCapitalize="words" style={{ marginTop: 10 }} /> : null}
    </View>
  );
}
