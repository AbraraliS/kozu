// The card face: the signature element. Credit-card proportions (ISO 7810, 1.586), gradient finish
// with a soft sheen, chip for payment cards, network mark, masked number until revealed.
import { LinearGradient } from "expo-linear-gradient";
import { View } from "react-native";
import { STYLES, network, typeOf, groupCard, maskNumber } from "../lib/cards";
import type { Card } from "../lib/hooks";
import { CARD_ICON, Icon } from "./Icon";
import { T } from "./kit";
import { font } from "./theme";

export const CARD_RATIO = 1.586;

export function cardStyle(c: Partial<Card>) {
  const ty = typeOf(c.cardType);
  return STYLES[(c.style as keyof typeof STYLES) || ty.style] || STYLES.graphite;
}

function displayNumber(c: Partial<Card>, reveal: boolean) {
  const n = String(c.number || "");
  if (!n) return "";
  if (c.cardType === "payment") return reveal ? groupCard(n) : maskNumber(n);
  if (c.cardType === "aadhaar") return reveal ? n.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ") : `XXXX XXXX ${n.replace(/\D/g, "").slice(-4)}`;
  if (c.cardType === "account") return reveal ? n : maskNumber(n);
  return n;
}

export function WalletCard({ c, width, reveal = false, testID }: { c: Partial<Card>; width: number; reveal?: boolean; testID?: string }) {
  const ty = typeOf(c.cardType);
  const s = cardStyle(c);
  const face = ty.face(c as any);
  const h = width / CARD_RATIO;
  const ink = s.ink;
  const dim = ink === "#FFFFFF" ? "rgba(255,255,255,0.72)" : "rgba(0,0,0,0.55)";
  const net = c.cardType === "payment" ? network(c.number) : "";
  const pad = width * 0.065;
  return (
    <View testID={testID} style={{ width, height: h, borderRadius: width * 0.055, borderCurve: "continuous", overflow: "hidden", boxShadow: "0 10px 28px rgba(0,0,0,0.28)" }}>
      <LinearGradient colors={s.c as any} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ position: "absolute", inset: 0 }} />
      {/* Sheen: light from the top-left, like a laminated card */}
      <LinearGradient colors={["rgba(255,255,255,0.22)", "rgba(255,255,255,0)"]} start={{ x: 0, y: 0 }} end={{ x: 0.7, y: 0.6 }} style={{ position: "absolute", inset: 0 }} />
      <View style={{ position: "absolute", width: width * 0.9, height: width * 0.9, borderRadius: width, right: -width * 0.45, top: -width * 0.55, backgroundColor: "rgba(255,255,255,0.06)" }} />
      <View style={{ flex: 1, padding: pad, justifyContent: "space-between" }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <T lines={1} style={{ color: ink, fontFamily: font.semibold, fontSize: width * 0.055, letterSpacing: -0.3 }}>{face.title}</T>
            {face.tag ? <T lines={1} style={{ color: dim, fontFamily: font.medium, fontSize: width * 0.036, marginTop: 2 }}>{face.tag}</T> : null}
          </View>
          {net ? (
            <T style={{ color: ink, fontFamily: font.bold, fontStyle: "italic", fontSize: width * 0.05, letterSpacing: -0.5 }}>{net}</T>
          ) : (
            <Icon name={CARD_ICON[ty.id] || "folder"} size={width * 0.075} color={dim} />
          )}
        </View>
        {c.cardType === "payment" ? (
          <LinearGradient colors={["#F7E3B0", "#C9A45C", "#E9CF8E"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
            style={{ width: width * 0.12, height: width * 0.09, borderRadius: width * 0.016, opacity: 0.95 }} />
        ) : null}
        <View>
          {face.number ? (
            <T lines={1} style={{ color: ink, fontFamily: font.medium, fontSize: width * 0.062, letterSpacing: width * 0.006, fontVariant: ["tabular-nums"] }}>{displayNumber(c, reveal)}</T>
          ) : null}
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginTop: width * 0.02 }}>
            <T lines={1} style={{ color: dim, fontFamily: font.medium, fontSize: width * 0.036, letterSpacing: 0.6, textTransform: "uppercase", flex: 1 }}>{face.name}</T>
            {face.right ? <T lines={1} style={{ color: dim, fontFamily: font.medium, fontSize: width * 0.036 }}>{face.right}</T> : null}
          </View>
        </View>
      </View>
    </View>
  );
}
