// The wallet stack, Samsung Wallet style.
// - Cards overlap, each showing its top band; the front card (most recently used) is whole.
// - Scrolling pins cards under the top bar, where they shrink into a pile.
// - Tap a card: it springs up to the top, the rest drop into a pile at the bottom, and quick actions
//   appear. Tap it again to open; slide it sideways for the next card; pull it down, tap the pile or close to put it back.
// - Two cards with the same name show their last digits in the band that stays in sight.
// The lifted card leans with the finger and catches the light; the pile leans back while it waits.
// Everything moves on the UI thread (shared values); only the selection is React state.
import { router } from "expo-router";
import { useContext, useEffect, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import Animated, {
  Extrapolation, FadeIn, FadeOut, interpolate, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withSpring, type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { copySecret } from "../lib/clip";
import { typeOf } from "../lib/cards";
import type { Card } from "../lib/hooks";
import { useVault } from "../lib/vault";
import { slotFromDrag } from "../lib/order";
import { useTabs } from "../lib/tabs";
import { Button, IconButton, Press, haptic } from "./kit";
import { ScrollCtx } from "./Screen";
import { openMenu } from "./menu";
import { CARD_RATIO, WalletCard } from "./WalletCard";

const SPRING = { duration: 460, dampingRatio: 0.8 };

/** onMove: hold a card, drag it up or down, let go (ids of the card and the one whose place it takes).
 *  Held still and let go, the card's menu opens instead. */
export function WalletStack({ cards, width, onMove }: { cards: Card[]; width: number; onMove?: (fromId: string, toId: string) => void }) {
  const ctx = useContext(ScrollCtx);
  const { height: screenH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const ch = width / CARD_RATIO;
  const peek = Math.round(ch * 0.3);
  const n = cards.length;
  const fallbackY = useSharedValue(0);
  const scrollY = ctx?.y || fallbackY;
  const barH = ctx?.barH || insets.top + 52;
  const stackY = useSharedValue(0); // the stack's top inside the scroll content
  const sel = useSharedValue(-1);
  const lift = useSharedValue(0); // 0 = stacked, 1 = one card lifted
  const drag = useSharedValue(0); // finger offset on the lifted card
  const [picked, setPicked] = useState<number>(-1);
  // Changing the lifted card: `prev` goes back to the pile while `sel` rises, both driven by one value.
  const prev = useSharedValue(-1);
  const swap = useSharedValue(1);
  const side = useSharedValue(0); // sideways finger offset on the lifted card
  // The tab pager stands still while a card is up, so sliding the card never changes the tab.
  const up = picked >= 0;
  useEffect(() => { if (!up) return; useTabs.getState().setHold(true); return () => useTabs.getState().setHold(false); }, [up]);
  useEffect(() => { if (picked >= n) { sel.set(-1); lift.set(0); setPicked(-1); } }, [picked, n]);
  // Top-to-bottom order: oldest at the top, the front (most recent) card last and whole.
  const order = [...cards].reverse();

  const names = order.map((c) => typeOf(c.cardType).face(c as any).title);
  const mark = (c: Card, i: number) => (c.number && names.filter((x) => x === names[i]).length > 1 ? String(c.number).replace(/\s/g, "").slice(-4) : undefined);

  const pick = (pos: number) => {
    haptic.light();
    prev.set(-1);
    swap.set(1);
    sel.set(pos);
    lift.set(reduced ? 1 : withSpring(1, SPRING));
    setPicked(pos);
  };
  const putBack = (velocity = 0) => {
    haptic.tap();
    // The finger's own speed carries on into the spring, so a flick feels like a flick.
    drag.set(reduced ? 0 : withSpring(0, { ...SPRING, velocity }));
    lift.set(reduced ? 0 : withSpring(0, SPRING));
    setPicked(-1);
  };
  /** Slid sideways: the card in front next (left) or the one behind it (right); at the ends it springs back. */
  const turnTo = (dir: 1 | -1, velocity = 0) => {
    const to = picked + dir;
    if (picked < 0 || to < 0 || to >= n) { side.set(withSpring(0, { ...SPRING, velocity })); return; }
    haptic.tap();
    prev.set(picked);
    sel.set(to);
    swap.set(reduced ? 1 : 0);
    if (!reduced) swap.set(withSpring(1, SPRING));
    side.set(reduced ? 0 : withSpring(0, { ...SPRING, velocity }));
    setPicked(to);
  };
  const open = (c: Card) => {
    useVault.getState().put("card", { ...c, usedAt: Date.now() } as any);
    router.push({ pathname: "/card/[id]", params: { id: c.id } });
  };

  // The action row rides under the lifted card, wherever the list is scrolled to.
  const actions = useAnimatedStyle(() => ({ transform: [{ translateY: Math.max(0, scrollY.get() + barH + 8 - stackY.get()) + ch + 14 }] }));
  const restH = (n - 1) * peek + ch;
  const visibleH = screenH - barH - 110; // above the tab bar
  return (
    <View onLayout={(e) => stackY.set(e.nativeEvent.layout.y)} style={{ height: picked >= 0 ? Math.max(restH, ch * 2 + 120 + n * 10) : restH }}>
      {order.map((c, pos) => (
        <StackCard key={c.id} c={c} pos={pos} n={n} width={width} ch={ch} peek={peek} scrollY={scrollY} stackY={stackY} barH={barH} sel={sel} prev={prev} swap={swap} side={side} mark={mark(c, pos)} onTurn={turnTo} lift={lift} drag={drag} visibleH={visibleH} picked={picked === pos} onDismiss={putBack}
          onLong={() => openMenu({ title: c.title || c.bank || typeOf(c.cardType).label, sub: typeOf(c.cardType).label, items: [
            { label: "Open", icon: "right", onPress: () => open(c) },
            ...(c.number ? [{ label: "Copy number", icon: "copy" as const, onPress: () => copySecret(typeOf(c.cardType).fields.find((f) => f.key === "number")?.label || "Number", String(c.number).replace(/\s/g, "")) }] : []),
            { label: "Edit", icon: "edit", onPress: () => router.push({ pathname: "/card-edit", params: { id: c.id } }) },
          ] })}
          canMove={!!onMove && n > 1 && picked < 0}
          onMove={(dy) => { const to = slotFromDrag(pos, dy, peek, n); if (to !== pos && onMove) { haptic.light(); onMove(c.id, order[to].id); } }}
          onPress={() => (picked === pos ? open(c) : picked >= 0 ? putBack() : pick(pos))} />
      ))}
      {picked >= 0 ? (
        <Animated.View entering={FadeIn.delay(160).duration(180)} exiting={FadeOut.duration(100)} style={[{ position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", gap: 10, zIndex: 200 }, actions]}>
          <Button testID="lift-open" title="Open" icon="right" small style={{ flex: 1 }} onPress={() => open(order[picked])} />
          {order[picked].number ? (
            <Button title="Copy number" icon="copy" kind="secondary" small style={{ flex: 1 }}
              onPress={() => copySecret(typeOf(order[picked].cardType).fields.find((f) => f.key === "number")?.label || "Number", String(order[picked].number).replace(/\s/g, ""))} />
          ) : null}
          <IconButton icon="close" label="Put back" onPress={() => putBack()} />
        </Animated.View>
      ) : null}
    </View>
  );
}

function StackCard({ c, pos, n, width, ch, peek, scrollY, stackY, barH, sel, prev, swap, side, mark, onTurn, lift, drag, visibleH, picked, onDismiss, onLong, onPress, canMove, onMove }: {
  c: Card; pos: number; n: number; width: number; ch: number; peek: number; scrollY: SharedValue<number>; stackY: SharedValue<number>; barH: number;
  sel: SharedValue<number>; prev: SharedValue<number>; swap: SharedValue<number>; side: SharedValue<number>; mark?: string; onTurn: (dir: 1 | -1, velocity: number) => void; lift: SharedValue<number>; drag: SharedValue<number>; visibleH: number; picked: boolean; onDismiss: (velocity: number) => void; onLong: () => void; onPress: () => void; canMove: boolean; onMove: (dy: number) => void;
}) {
  // Hold and move: the tab pager waits while a card is held (useTabs.hold).
  const my = useSharedValue(0);
  const moving = useSharedValue(false);
  const hold = (h: boolean) => { useTabs.getState().setHold(h); if (h) haptic.light(); };
  const move = Gesture.Pan()
    .enabled(canMove)
    .activateAfterLongPress(350)
    .onStart(() => { moving.set(true); scheduleOnRN(hold, true); })
    .onUpdate((e) => { my.set(e.translationY); })
    .onEnd((e) => {
      if (Math.abs(e.translationY) < 12 && Math.abs(e.translationX) < 12) scheduleOnRN(onLong);
      else scheduleOnRN(onMove, e.translationY);
    })
    // Let go: the card glides into its place (it used to jump back), staying on top until it lands.
    .onFinalize(() => { moving.set(false); my.set(withSpring(0, SPRING)); scheduleOnRN(hold, false); });
  const pan = Gesture.Pan()
    .enabled(picked)
    // Down only: an upward swipe stays with the page, so the list never feels stuck under a lifted card.
    .activeOffsetY(10)
    .failOffsetY(-6)
    .failOffsetX([-24, 24])
    .onUpdate((e) => { drag.set(e.translationY > 0 ? e.translationY : e.translationY * 0.2); })
    .onEnd((e) => {
      if (e.translationY > 90 || e.velocityY > 700) scheduleOnRN(onDismiss, e.velocityY);
      else drag.set(withSpring(0, { duration: 360, dampingRatio: 0.8, velocity: e.velocityY }));
    });
  const slide = Gesture.Pan()
    .enabled(picked && n > 1)
    .activeOffsetX([-14, 14])
    .failOffsetY([-14, 14])
    .onUpdate((e) => { side.set((e.translationX > 0 ? pos > 0 : pos < n - 1) ? e.translationX : e.translationX * 0.25); })
    .onEnd((e) => {
      const far = Math.abs(e.translationX) > width * 0.24 || Math.abs(e.velocityX) > 650;
      const same = Math.sign(e.translationX) === Math.sign(e.velocityX) || Math.abs(e.velocityX) < 200;
      if (far && same) scheduleOnRN(onTurn, e.translationX < 0 ? 1 : -1, e.velocityX);
      else side.set(withSpring(0, { duration: 360, dampingRatio: 0.8, velocity: e.velocityX }));
    });
  // Light runs across the lifted card as it rises, then follows the finger. The others keep theirs off the edge.
  const light = useDerivedValue(() => (sel.get() === pos ? interpolate(lift.get(), [0, 1], [-1, 1], Extrapolation.CLAMP) - Math.min(1.6, Math.max(0, drag.get()) / 140) - Math.min(1.2, Math.abs(side.get()) / width) - (1 - swap.get()) : -1));
  const style = useAnimatedStyle(() => {
    const base = pos * peek;
    // Where the top of the visible area is, in the stack's own coordinates.
    const viewTop = scrollY.get() + barH + 8 - stackY.get();
    const pinAt = viewTop + pos * 6;
    const pinned = Math.max(0, pinAt - base);
    const yRest = base + pinned;
    const squeeze = interpolate(pinned, [0, ch], [0, 1], Extrapolation.CLAMP);
    // Lifted layout: the chosen card at the top of the view, the rest in a shallow pile at the bottom.
    const s = sel.get();
    const isSel = s === pos;
    // While the lifted card changes, the old one sinks into the pile and the pile closes up around it.
    const p = prev.get(), w = p < 0 ? 1 : swap.get();
    const at = (chosen: number) => { const o = pos < chosen ? pos : pos - 1; return chosen === pos ? 0 : ch + 84 + o * 10; };
    const wasSel = p === pos && w < 1;
    const k = pos < s ? pos : pos - 1; // order among the others
    const top = Math.max(0, viewTop);
    const yLift = top + (p < 0 ? at(s) : at(p) + (at(s) - at(p)) * w);
    // How much this card is the lifted one: 1 at the top, 0 in the pile.
    const own = isSel ? w : wasSel ? 1 - w : 0;
    // The others follow the lifted card in a slight wave (each a touch later), not all at once.
    const raw = lift.get();
    const lag = isSel ? 0 : Math.min(0.24, k * 0.05);
    const l = lag ? Math.min(1, Math.max(0, (raw - lag) / (1 - lag))) : raw;
    const y = yRest + (yLift - yRest) * l + (isSel ? drag.get() : 0) + my.get();
    const scale = (1 - squeeze * 0.07) * (1 - (1 - own) * l * (0.1 - Math.max(0, k) * 0.008));
    // Leaning: the lifted card tips as it travels and as it is pulled; the pile tips back a little.
    const lean = isSel ? Math.sin(Math.min(1, Math.max(0, l)) * Math.PI) * 9 - Math.min(10, Math.max(0, drag.get()) * 0.05) : -l * 5 * (1 - own);
    // The finger carries the lifted card sideways, turning it a little like a card in the hand.
    const x = isSel ? side.get() * w : wasSel ? side.get() : 0;
    return {
      transform: [{ perspective: 1200 }, { translateX: x }, { translateY: y }, { rotateZ: `${(x / width) * 7}deg` }, { rotateX: `${lean}deg` }, { scale }],
      opacity: 1 - squeeze * 0.35,
      zIndex: moving.get() || Math.abs(my.get()) > 0.5 ? 150 : isSel && raw > 0.01 ? 100 : pos,
      // A held card floats: a soft shadow while it is moved or settling.
      boxShadow: moving.get() || Math.abs(my.get()) > 0.5 ? "0 14px 30px rgba(0,0,0,0.22)" : "0 0 0 rgba(0,0,0,0)",
    };
  });
  return (
    <GestureDetector gesture={Gesture.Race(pan, slide, move)}>
    <Animated.View style={[{ position: "absolute", top: 0, left: 0, width, height: ch }, style]}>
      <Press testID={`card-${typeOf(c.cardType).id}-${n - 1 - pos}`} scaleTo={0.98} onPress={onPress} onLongPress={canMove || picked ? undefined : onLong} accessibilityActions={picked ? [{ name: "increment", label: "Next card" }, { name: "decrement", label: "Previous card" }] : undefined}
        onAccessibilityAction={(e) => onTurn(e.nativeEvent.actionName === "increment" ? 1 : -1, 0)} accessibilityLabel={c.title || typeOf(c.cardType).label}>
        <WalletCard c={c} width={width} light={light} mark={mark} />
      </Press>
    </Animated.View>
    </GestureDetector>
  );
}
