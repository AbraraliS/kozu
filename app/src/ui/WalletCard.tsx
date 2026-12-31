// The card face: the signature element. Credit-card proportions (ISO 7810, 1.586), one flat colour, a real chip and
// contactless mark for payment cards, network mark, masked number until revealed.
// Flat shapes one shade off its colour, as on real bank cards (pictures from scripts/backdrop.mjs).
// FlipCard turns it over: the back has the stripe, the signature strip and the CVV (only once revealed).
import { Image } from "expo-image";
import { memo, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { STYLES, engravingOf, finishOf, network, typeOf, groupCard, maskNumber } from "../lib/cards";
import type { Card } from "../lib/hooks";
import { CARD_ICON, Icon } from "./Icon";
import { T, haptic } from "./kit";
import { font } from "./theme";

export const CARD_RATIO = 1.586;

export function cardStyle(c: Partial<Card>) {
  const ty = typeOf(c.cardType);
  return STYLES[finishOf(c, ty.style)] || STYLES.graphite;
}

function displayNumber(c: Partial<Card>, reveal: boolean) {
  const n = String(c.number || "");
  if (!n) return "";
  if (c.cardType === "payment") return reveal ? groupCard(n) : maskNumber(n);
  if (c.cardType === "aadhaar") return reveal ? n.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ") : `XXXX XXXX ${n.replace(/\D/g, "").slice(-4)}`;
  if (c.cardType === "account") return reveal ? n : maskNumber(n);
  return n;
}

const dimOf = (ink: string) => (ink === "#FFFFFF" ? "rgba(255,255,255,0.72)" : ink === "#E8C36A" ? "rgba(232,195,106,0.72)" : "rgba(0,0,0,0.55)");

/** EMV chip: brushed gold with its contact lines. */
function Chip({ w }: { w: number }) {
  return (
    <View style={{ backgroundColor: "#D8B46C", width: w, height: w * 0.76, borderRadius: w * 0.15, overflow: "hidden" }}>
      <Svg width="100%" height="100%" viewBox="0 0 50 38">
        <Path d="M0 13h15M0 25h15M35 13h15M35 25h15M15 0v38M35 0v38M15 19H0M35 19h15" stroke="rgba(90,62,16,0.55)" strokeWidth={1.1} fill="none" />
        <Rect x={15} y={10} width={20} height={18} rx={5} stroke="rgba(90,62,16,0.55)" strokeWidth={1.1} fill="rgba(255,255,255,0.18)" />
      </Svg>
    </View>
  );
}
function Contactless({ s, color }: { s: number; color: string }) {
  return (
    <Svg width={s} height={s} viewBox="0 0 24 24">
      <Path d="M6 8.5a7 7 0 0 1 0 7M10 6.2a11.5 11.5 0 0 1 0 11.6M14 4a16 16 0 0 1 0 16" stroke={color} strokeWidth={2} strokeLinecap="round" fill="none" />
    </Svg>
  );
}
function Network({ name, w, ink }: { name: string; w: number; ink: string }) {
  if (name === "Mastercard") return (
    <Svg width={w * 0.125} height={w * 0.078} viewBox="0 0 40 25" accessibilityLabel="Mastercard">
      <Circle cx={12.5} cy={12.5} r={12.5} fill="#EB001B" />
      <Circle cx={27.5} cy={12.5} r={12.5} fill="#F79E1B" />
      <Path d="M20 2.5a12.5 12.5 0 0 1 0 20a12.5 12.5 0 0 1 0-20" fill="#FF5F00" />
    </Svg>
  );
  return <T style={{ color: ink, fontFamily: font.bold, fontStyle: name === "AMEX" ? "normal" : "italic", fontSize: w * 0.056, letterSpacing: name === "VISA" ? 0.4 : -0.4 }}>{name}</T>;
}

const ART = { pay: require("../../assets/card-discs.png"), id: require("../../assets/card-seal.png"), other: require("../../assets/card-sweep.png") };
const LINES = { tide: require("../../assets/card-tide.png"), rings: require("../../assets/card-rings.png"), rays: require("../../assets/card-rays.png"), rose: require("../../assets/card-rose.png"), hills: require("../../assets/card-hills.png"), weave: require("../../assets/card-weave.png") };
const artOf = (c: Partial<Card>) => (c.cardType === "payment" ? LINES[engravingOf(c)] : c.cardType === "account" ? ART.pay : typeOf(c.cardType).group === "id" ? ART.id : ART.other);

/** The body both sides share: colour, shapes and a hairline edge. */
function Body({ c, width, layer, children }: { c: Partial<Card>; width: number; layer?: boolean; children: React.ReactNode }) {
  const s = cardStyle(c);
  const light = s.ink !== "#FFFFFF" && s.ink !== "#E8C36A";
  return (
    // Kept as one picture on the graphics chip, so moving it costs next to nothing.
    <View renderToHardwareTextureAndroid={layer} style={{ width, height: width / CARD_RATIO, borderRadius: width * 0.055, borderCurve: "continuous", overflow: "hidden", backgroundColor: s.c, borderWidth: 1, borderColor: light ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.14)" }}>
      <Image source={artOf(c)} tintColor={s.ink} contentFit="cover" cachePolicy="memory" style={[StyleSheet.absoluteFill, { opacity: c.cardType === "payment" ? (light ? 0.2 : 0.3) : light ? 0.07 : 0.13 }]} />
      {children}
    </View>
  );
}

type FaceProps = { c: Partial<Card>; width: number; reveal?: boolean; testID?: string; /** Last digits beside the name, when another card in the stack looks the same. */ mark?: string; /** What is due on it, in place of the line under the name. */ tag?: string; /** In the stack: nothing inside it moves, and its shadow is the phone's own, which is free. */ still?: boolean; /** Kept as a picture (about 3 MB each, so only in a short stack). */ layer?: boolean };

/** Drawn again only when its own card changes: the stack re-renders on every tap. */
export const WalletCard = memo(function WalletCard({ c, width, reveal = false, testID, mark, tag, still, layer }: FaceProps) {
  const ty = typeOf(c.cardType);
  const face = ty.face(c as any);
  const { ink } = cardStyle(c);
  const dim = dimOf(ink);
  const pay = c.cardType === "payment";
  const net = pay ? network(c.number) : "";
  return (
    <View testID={testID} style={[{ width, borderRadius: width * 0.055, borderCurve: "continuous" }, still ? { elevation: 4, backgroundColor: cardStyle(c).c } : { boxShadow: "0px 4px 14px rgba(0,0,0,0.16)" }]}>
      <Body c={c} width={width} layer={layer}>
        <View style={{ flex: 1, padding: width * 0.065, justifyContent: "space-between" }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <T lines={1} style={{ color: ink, fontFamily: font.semibold, fontSize: width * 0.055, letterSpacing: -0.3 }}>{face.title}{mark ? <T style={{ color: dim, fontFamily: font.medium, fontSize: width * 0.044, fontVariant: ["tabular-nums"] }}>{`  •• ${mark}`}</T> : null}</T>
              {tag || face.tag ? <T lines={1} style={{ color: tag ? ink : dim, fontFamily: tag ? font.semibold : font.medium, fontSize: width * 0.036, marginTop: 2 }}>{tag || face.tag}</T> : null}
            </View>
            {net ? <Network name={net} w={width} ink={ink} /> : <Icon name={CARD_ICON[ty.id] || "folder"} size={width * 0.075} color={dim} />}
          </View>
          {pay ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: width * 0.025 }}>
              <Chip w={width * 0.125} />
              <Contactless s={width * 0.06} color={dim} />
            </View>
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
      </Body>
    </View>
  );
});

function CardBack({ c, width, reveal }: FaceProps) {
  const { ink } = cardStyle(c);
  const dim = dimOf(ink);
  const cvv = String(c.cvv || "");
  return (
    <View style={{ width, borderRadius: width * 0.055, borderCurve: "continuous", boxShadow: "0px 4px 14px rgba(0,0,0,0.16)" }}>
      <Body c={c} width={width}>
        <View style={{ height: width * 0.12, marginTop: width * 0.06, backgroundColor: "#0B0B0D" }} />
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: width * 0.05, marginHorizontal: width * 0.065 }}>
          <View style={{ flex: 1, height: width * 0.095, backgroundColor: "#EFEBE1", justifyContent: "center", paddingHorizontal: 10 }}>
            <T lines={1} style={{ color: "#6A655A", fontFamily: font.regular, fontStyle: "italic", fontSize: width * 0.036 }}>{String(c.name || c.holder || "")}</T>
          </View>
          <View style={{ height: width * 0.095, minWidth: width * 0.16, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" }}>
            <T testID="card-cvv" num style={{ color: "#1C1C1E", fontFamily: font.semibold, fontSize: width * 0.045 }}>{cvv ? (reveal ? cvv : "•••") : "CVV"}</T>
          </View>
        </View>
        <View style={{ flex: 1, justifyContent: "flex-end", padding: width * 0.065 }}>
          <T lines={1} style={{ color: dim, fontFamily: font.medium, fontSize: width * 0.036 }}>{String(c.bank || c.title || "")}</T>
        </View>
      </Body>
    </View>
  );
}

/** A payment card you can turn over: slide sideways (it follows the finger) or use the button the screen offers. */
export function FlipCard({ c, width, reveal, testID, back, onBack }: FaceProps & { back: boolean; onBack: (b: boolean) => void }) {
  const reduced = useReducedMotion();
  const turn = useSharedValue(back ? 1 : 0); // half turns: even = front, odd = back
  const from = useSharedValue(0);
  const [side, setSide] = useState(back); // for screen readers: only the side in view is read
  useEffect(() => {
    setSide(back);
    if (Math.abs(Math.round(turn.get()) % 2) !== (back ? 1 : 0)) turn.set(reduced ? (back ? 1 : 0) : withSpring(back ? 1 : 0, { duration: 620, dampingRatio: 0.78 }));
  }, [back]);
  const settle = (b: boolean) => { haptic.light(); onBack(b); };
  const pan = Gesture.Pan()
    .enabled(!reduced)
    .activeOffsetX([-12, 12])
    .failOffsetY([-12, 12])
    .onStart(() => { from.set(turn.get()); })
    .onUpdate((e) => { turn.set(from.get() + e.translationX / width); })
    .onEnd((e) => {
      const start = Math.round(from.get());
      const to = start + Math.max(-1, Math.min(1, Math.round((e.translationX + e.velocityX * 0.18) / width)));
      turn.set(withSpring(to, { duration: 560, dampingRatio: 0.8, velocity: e.velocityX / width }));
      if (to !== start) scheduleOnRN(settle, Math.abs(to % 2) === 1);
    });
  const frontStyle = useAnimatedStyle(() => {
    const a = turn.get() * 180;
    return { transform: [{ perspective: 1100 }, { rotateY: `${a}deg` }, { scale: 1 - 0.05 * Math.abs(Math.sin(turn.get() * Math.PI)) }] };
  });
  const backStyle = useAnimatedStyle(() => ({ transform: [{ perspective: 1100 }, { rotateY: `${turn.get() * 180 + 180}deg` }, { scale: 1 - 0.05 * Math.abs(Math.sin(turn.get() * Math.PI)) }] }));
  const hidden = { backfaceVisibility: "hidden" } as const;
  return (
    <GestureDetector gesture={pan}>
      <View testID={testID} collapsable={false} style={{ width, height: width / CARD_RATIO }}>
        <Animated.View pointerEvents="none" importantForAccessibility={side ? "no-hide-descendants" : "auto"} style={[hidden, frontStyle]}><WalletCard c={c} width={width} reveal={reveal} /></Animated.View>
        <Animated.View pointerEvents="none" importantForAccessibility={side ? "auto" : "no-hide-descendants"} style={[{ position: "absolute", top: 0, left: 0 }, hidden, backStyle]}><CardBack c={c} width={width} reveal={reveal} /></Animated.View>
      </View>
    </GestureDetector>
  );
}
