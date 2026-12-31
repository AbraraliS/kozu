// Add to wallet: one big "Scan" that works out what the card is and fills it in, or pick a type.
import { friendlyError } from "../lib/errors";
import { SheetScroll } from "../ui/SheetScroll";
import { fromChipLabel } from "../lib/scan";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { create } from "zustand";
import { CARD_TYPES } from "../lib/cards";
import { jpegBase64, readQr, readText, readTextTurned, scanDocuments } from "../lib/capture";
import { readAadhaarQr, readIdText, readPaymentCard } from "../lib/scan";
import { CARD_ICON, Icon } from "../ui/Icon";
import { Press, T, haptic } from "../ui/kit";
import { toast } from "../ui/toast";
import { nfc } from "../../modules/kosh-nfc";
import { Logo } from "../ui/Logo";
import Animated, { FadeIn } from "react-native-reanimated";
import { radius, space, useTheme } from "../ui/theme";

export type CardDraft = { cardType: string; fields: Record<string, string>; photos: string[]; barcode?: { value: string; format: string }; found: string[] };
export const useCardDraft = create<{ d: CardDraft | null; set(d: CardDraft | null): void }>((set) => ({ d: null, set: (d) => set({ d }) }));

/** Scan one or two sides and work out what it is. Exported for tests of the flow. */
export async function scanCard(): Promise<CardDraft | null> {
  const uris = await scanDocuments(2);
  if (!uris.length) return null;
  return cardFromUris(uris);
}

/** Work out a card from already-scanned pages (also used by "Scan anything"). */
export async function cardFromUris(uris: string[], known?: { texts: string[] }): Promise<CardDraft> {
  const texts = known?.texts || (await Promise.all(uris.map(readText)));
  const text = texts.join("\n");
  const qrs = (await Promise.all(uris.map(readQr))).filter(Boolean) as { value: string; format: string }[];
  const photos = await Promise.all(uris.map((u) => jpegBase64(u, 1400, 0.85)));
  // Aadhaar secure QR has everything, even when the print is hard to read.
  for (const q of qrs) {
    const a = readAadhaarQr(q.value);
    if (a) {
      const fromText = readIdText(text);
      return { cardType: "aadhaar", fields: { ...a.fields, ...(fromText.cardType === "aadhaar" && fromText.fields.number ? { number: fromText.fields.number } : {}) }, photos, found: a.found };
    }
  }
  let pay = readPaymentCard(text);
  // No number, but the photo looks like a card: it may be sideways. Try it turned both ways (on the phone).
  if (!pay.fields.number && uris[0] && !readIdText(text).cardType) {
    for (const deg of [90, 270] as const) {
      const turned = await readTextTurned(uris[0], deg).catch(() => "");
      const p2 = readPaymentCard(`${turned}\n${text}`);
      if (p2.fields.number) { pay = p2; break; }
    }
  }
  if (pay.fields.number) return { cardType: "payment", fields: pay.fields, photos, found: pay.found };
  const id = readIdText(text);
  const barcode = qrs[0];
  return { cardType: id.cardType || "other", fields: id.fields, photos, found: id.found, barcode: barcode && !["aadhaar", "pan"].includes(id.cardType || "") ? barcode : undefined };
}

/** What people add most comes first; passwords and keys have a page of their own, so they come last. */
const ORDER = [...CARD_TYPES.filter((x) => x.group !== "secret"), ...CARD_TYPES.filter((x) => x.group === "secret")];

export default function CardNew() {
  const t = useTheme();
  const [busy, setBusy] = useState(false);
  const [tapping, setTapping] = useState(false);
  const nfcState = nfc?.state() ?? "none";
  /** Tap a contactless card on the back of the phone: number, expiry and network fill themselves. */
  const tap = async () => {
    if (!nfc) return;
    if (tapping) { nfc.cancel(); setTapping(false); return; }
    setTapping(true);
    haptic.tap();
    try {
      const r = await nfc.readCard();
      haptic.success();
      const fields: Record<string, string> = { number: r.number.replace(/(\d{4})(?=\d)/g, "$1 "), expiry: r.expiry };
      if (r.holder) fields.holder = r.holder;
      // The chip's own app name often says the bank and whether it is debit or credit.
      const chip = fromChipLabel(r.label || "");
      if (chip.bank) fields.bank = chip.bank;
      if (chip.variant) fields.variant = chip.variant;
      useCardDraft.getState().set({ cardType: "payment", fields, photos: [], found: Object.keys(fields) });
      router.replace("/card-edit");
    } catch (e: any) {
      if (e?.code !== "cancelled" && !/stopped|new read/i.test(e?.message || "")) toast(friendlyError(e, "Could not read the card"), { error: true });
    } finally {
      setTapping(false);
    }
  };
  // Listen for a card as soon as the screen opens: just hold it to the back of the phone.
  useEffect(() => {
    if (nfcState === "on") tap();
    return () => nfc?.cancel();
  }, []);
  // The card camera: a card-shaped frame, cropped exactly, read on the phone (lib/cardframe, card-scan).
  const scan = () => {
    haptic.tap();
    nfc?.cancel();
    router.replace("/card-scan");
  };
  return (
    <SheetScroll contentContainerStyle={{ padding: space.l, paddingTop: 28, paddingBottom: 40 }}>
      <Press testID="scan-any" onPress={scan} disabled={busy} style={{ borderRadius: radius.xl, backgroundColor: t.accent, padding: 22, flexDirection: "row", alignItems: "center", gap: 16 }}>
        <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: "rgba(0,0,0,0.12)", alignItems: "center", justifyContent: "center" }}>
          <Icon name="scan" size={30} color={t.accentInk} />
        </View>
        <View style={{ flex: 1 }}>
          <T v="title3" style={{ color: t.accentInk }}>{busy ? "Reading…" : "Scan a card"}</T>
          <T v="sub" style={{ color: t.accentInk, opacity: 0.75 }}>Front, then back. Kozu fills the rest.</T>
        </View>
      </Press>
      {nfcState !== "none" ? (
        <Press testID="nfc-tap" onPress={nfcState === "off" ? () => toast("Turn on NFC in the phone's settings, then tap here.") : tap}
          style={{ marginTop: space.m, borderRadius: radius.xl, backgroundColor: t.surface, padding: 18, flexDirection: "row", alignItems: "center", gap: 16 }}>
          <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
            {tapping ? <Logo size={34} loading shadow={false} /> : <Icon name="card" size={28} color={t.accent} />}
          </View>
          <View style={{ flex: 1 }}>
            <T v="headline">{tapping ? "Hold a bank card on the back" : "Tap a bank card"}</T>
            <T v="footnote" c="label2">{tapping ? "Ready. Keep it still for two seconds." : nfcState === "off" ? "NFC is off in phone settings" : "Contactless: number and expiry fill instantly"}</T>
          </View>
        </Press>
      ) : null}
      {tapping ? <Animated.View entering={FadeIn}><T v="caption" c="label3" center style={{ marginTop: 8 }}>Only the number, expiry and network are read. The PIN and CVV are not on the chip.</T></Animated.View> : null}
      <T v="title3" style={{ marginTop: space.xxl, marginBottom: space.m, marginLeft: 4 }}>Or choose</T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {ORDER.map((ty) => (
          <Press key={ty.id} testID={`type-${ty.id}`} onPress={() => { useCardDraft.getState().set({ cardType: ty.id, fields: {}, photos: [], found: [] }); router.replace("/card-edit"); }}
            style={{ width: "31.4%", aspectRatio: 1.15, borderRadius: radius.l, backgroundColor: t.surface, alignItems: "center", justifyContent: "center", gap: 8 }}>
            <Icon name={CARD_ICON[ty.id] || "folder"} size={26} color={t.accent} />
            <T v="caption" center>{ty.label}</T>
          </Press>
        ))}
      </View>
    </SheetScroll>
  );
}
