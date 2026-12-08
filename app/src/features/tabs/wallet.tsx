// Wallet: the stack. The card you used last sits in front; tap to open, add with the button.
import { usePullRefresh } from "../../lib/refresh";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import { expiries, GROUPS, isSecretType, typeOf } from "../../lib/cards";
import { saveSettings, useCards, useSettings } from "../../lib/hooks";
import { reorder, sortByOrder } from "../../lib/order";
import { toast } from "../../ui/toast";
import { ownerOf, useWalletFolder } from "../../lib/tabs";
import { CARD_ICON, Icon } from "../../ui/Icon";
import { Card, Chip, Empty, IconButton, Press, Row, Section, T } from "../../ui/kit";
import { Fab, Screen } from "../../ui/Screen";
import { CARD_RATIO } from "../../ui/WalletCard";
import { WalletStack } from "../../ui/WalletStack";
import { space, useTheme } from "../../ui/theme";

export default function Wallet() {
  const pull = usePullRefresh();
  const t = useTheme();
  const all = useCards();
  // Passwords are not cards: they live on the Passwords screen (top button, and the row below).
  const items = useMemo(() => all.filter((c) => !isSecretType(c.cardType)), [all]);
  const pwCount = all.length - items.length;
  // Folders: my cards in front; each person's cards (Ammi, Bhai) in their own folder.
  const folder = useWalletFolder((s) => s.folder);
  const openFolder = useWalletFolder((s) => s.open);
  const folders = useMemo(() => {
    const m = new Map<string, { name: string; n: number }>();
    for (const c of items) { const o = ownerOf(c as any); if (o) { const k = o.toLowerCase(); m.set(k, { name: m.get(k)?.name || o, n: (m.get(k)?.n || 0) + 1 }); } }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [items]);
  // Hand-made order (hold and move a card) first; cards added since go in front.
  const cardOrder = useSettings().cardOrder;
  const sorted = useMemo(() => sortByOrder(items, cardOrder, true), [items, cardOrder]);
  const cards = useMemo(() => sorted.filter((c) => ownerOf(c as any).toLowerCase() === folder.toLowerCase()), [sorted, folder]);
  const moveCard = (from: string, to: string) => {
    saveSettings({ cardOrder: reorder(sorted.map((c) => c.id), cardOrder, from, to) }).catch(() => toast("Could not save the order. Try again.", { error: true }));
  };
  const { width } = useWindowDimensions();
  const [group, setGroup] = useState("all");
  const shown = useMemo(() => cards.filter((c) => group === "all" || typeOf(c.cardType).group === group), [cards, group]);
  const cw = width - space.l * 2;
  const ch = cw / CARD_RATIO;
  const peek = Math.round(ch * 0.27);
  const soon = items.flatMap((c) => expiries(c).filter((e) => e.days <= 60).map((e) => ({ c, e }))).sort((a, b) => a.e.days - b.e.days);
  return (
    <Screen testID="wallet" title={folder ? `${folder}'s cards` : "Wallet"} {...pull}>
      {folder ? (
        <Press testID="folder-back" onPress={() => openFolder("")} scaleTo={0.97} style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", height: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: t.fill, marginBottom: space.m }}>
          <Icon name="back" size={16} color={t.label} />
          <T v="label">My cards</T>
        </Press>
      ) : null}
      {cards.length ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space.l }} contentContainerStyle={{ paddingHorizontal: space.l, gap: 8, marginBottom: space.l }}>
            {GROUPS.filter(([k]) => k !== "secret").map(([k, l]) => <Chip key={k} label={l} active={group === k} onPress={() => setGroup(k)} />)}
          </ScrollView>
          <WalletStack key={group} cards={shown} width={cw} onMove={moveCard} />
          {!folder ? <Folders list={folders} onOpen={openFolder} /> : null}
          {!folder && pwCount ? <PasswordsRow n={pwCount} /> : null}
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
          {!folder ? <Folders list={folders} onOpen={openFolder} /> : null}
          {!folder && pwCount ? <PasswordsRow n={pwCount} /> : null}
          <Empty title={folder ? `No cards for ${folder} yet` : "Your wallet is empty"} sub="Scan a bank card, Aadhaar, PAN, licence or any pass. Kozu reads it and fills the details." action="Scan a card" onAction={() => router.push("/card-new")} />
        </View>
      )}
    </Screen>
  );
}

function PasswordsRow({ n }: { n: number }) {
  const t = useTheme();
  return (
    <Press testID="wallet-passwords" onPress={() => router.push("/passwords")} scaleTo={0.98}
      style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: space.l, padding: 14, borderRadius: 20, backgroundColor: t.surface }}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
        <Icon name="lock" size={20} color={t.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <T v="callout">Passwords</T>
        <T v="footnote" c="label2">{n} saved</T>
      </View>
      <Icon name="right" size={16} color={t.label3} />
    </Press>
  );
}

/** Each person's folder: their name and how many cards. Add a card and pick "Whose" to make one. */
function Folders({ list, onOpen }: { list: { name: string; n: number }[]; onOpen: (f: string) => void }) {
  const t = useTheme();
  if (!list.length) return null;
  return (
    <View style={{ marginTop: space.l }}>
      <T v="label" c="label2" style={{ marginLeft: 4, marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.5 }}>Family & others</T>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {list.map((f) => (
          <Press key={f.name} testID={`folder-${f.name}`} onPress={() => onOpen(f.name)} scaleTo={0.97}
            style={{ width: "48%", flexGrow: 1, flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 18, backgroundColor: t.surface }}>
            <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: t.accentSoft, alignItems: "center", justifyContent: "center" }}>
              <Icon name="folder" size={19} color={t.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <T v="callout" lines={1}>{f.name}</T>
              <T v="footnote" c="label2">{f.n} {f.n === 1 ? "card" : "cards"}</T>
            </View>
          </Press>
        ))}
      </View>
    </View>
  );
}
