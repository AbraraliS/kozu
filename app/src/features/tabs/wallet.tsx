// Wallet: the stack. The card you used last sits in front; tap to open, add with the button.
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import { expiries, GROUPS, typeOf } from "../../lib/cards";
import { useCards } from "../../lib/hooks";
import { CARD_ICON } from "../../ui/Icon";
import { Card, Chip, Empty, IconButton, Press, Row, Section, T } from "../../ui/kit";
import { Fab, Screen } from "../../ui/Screen";
import { CARD_RATIO, WalletCard } from "../../ui/WalletCard";
import { space, useTheme } from "../../ui/theme";

export default function Wallet() {
  const t = useTheme();
  const cards = useCards();
  const { width } = useWindowDimensions();
  const [group, setGroup] = useState("all");
  const shown = useMemo(() => cards.filter((c) => group === "all" || typeOf(c.cardType).group === group), [cards, group]);
  const cw = width - space.l * 2;
  const ch = cw / CARD_RATIO;
  const peek = Math.round(ch * 0.27);
  const soon = cards.flatMap((c) => expiries(c).filter((e) => e.days <= 60).map((e) => ({ c, e }))).sort((a, b) => a.e.days - b.e.days);
  return (
    <Screen testID="wallet" title="Wallet" fab={<Fab testID="add-card" label="Add card" onPress={() => router.push("/card-new")} />}
      right={<IconButton icon="qr" label="Scan a QR code" onPress={() => router.push({ pathname: "/qr", params: { mode: "view" } })} />}>
      {cards.length ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l }} contentContainerStyle={{ paddingHorizontal: space.l, gap: 8, marginBottom: space.l }}>
            {GROUPS.map(([k, l]) => <Chip key={k} label={l} active={group === k} onPress={() => setGroup(k)} />)}
          </ScrollView>
          <View style={{ height: shown.length ? ch + peek * (shown.length - 1) : 0 }}>
            {/* Back to front: the first card (most recently used) is drawn last, fully visible at the bottom of the stack */}
            {[...shown].reverse().map((c, i) => {
              const pos = shown.length - 1 - i; // 0 = front
              const top = (shown.length - 1 - pos) * peek;
              return (
                <Animated.View key={c.id} layout={LinearTransition.duration(260)} entering={FadeIn.duration(200)} style={{ position: "absolute", top, left: 0 }}>
                  <Press testID={`card-${typeOf(c.cardType).id}-${pos}`} scaleTo={0.98} onPress={() => router.push({ pathname: "/card/[id]", params: { id: c.id } })}>
                    <WalletCard c={c} width={cw} />
                  </Press>
                </Animated.View>
              );
            })}
          </View>
          {soon.length ? (
            <Section title="Coming up">
              <Card pad={false}>
                {soon.slice(0, 5).map(({ c, e }, i) => (
                  <Row key={c.id + e.label} icon={CARD_ICON[c.cardType] || "folder"} tint={e.days < 0 ? t.red : e.days <= 30 ? t.orange : t.accent}
                    title={c.bank || c.title || c.store || c.insurer || c.model || typeOf(c.cardType).label} sub={e.label}
                    right={e.days < 0 ? "Expired" : e.days === 0 ? "Today" : `${e.days} days`} rightColor={e.days <= 30 ? "orange" : "label2"} last={i === Math.min(soon.length, 5) - 1}
                    onPress={() => router.push({ pathname: "/card/[id]", params: { id: c.id } })} />
                ))}
              </Card>
            </Section>
          ) : null}
        </>
      ) : (
        <View>
          <Press testID="empty-wallet" scaleTo={0.98} onPress={() => router.push("/card-new")} accessibilityLabel="Scan a card"
            style={{ alignSelf: "center", width: cw * 0.72, height: (cw * 0.72) / CARD_RATIO + 28, marginTop: space.m }}>
            {[0, 1, 2].map((i) => {
              const w = cw * 0.72 * (0.88 + i * 0.06);
              const front = i === 2;
              return (
                <View key={i} style={{ position: "absolute", top: i * 14, alignSelf: "center", width: w, height: w / CARD_RATIO, borderRadius: 16, overflow: "hidden",
                  backgroundColor: t.surface, borderWidth: front ? 1.5 : 1, borderStyle: front ? "dashed" : "solid", borderColor: front ? t.accent : t.sep,
                  opacity: front ? 1 : 0.55 + i * 0.2 }}>
                  {front ? (
                    <View style={{ flex: 1, backgroundColor: t.accentSoft, padding: 16, justifyContent: "space-between" }}>
                      <View style={{ width: 36, height: 26, borderRadius: 6, backgroundColor: t.accent, opacity: 0.35 }} />
                      <View style={{ gap: 7 }}>
                        <View style={{ width: "62%", height: 10, borderRadius: 5, backgroundColor: t.accent, opacity: 0.25 }} />
                        <View style={{ width: "38%", height: 10, borderRadius: 5, backgroundColor: t.accent, opacity: 0.18 }} />
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </Press>
          <Empty title="Your wallet is empty" sub="Scan a bank card, Aadhaar, PAN, licence or any pass. Kosh reads it and fills the details." action="Scan a card" onAction={() => router.push("/card-new")} />
        </View>
      )}
    </Screen>
  );
}
