// The wallet stack, as in Samsung Wallet and Apple Wallet.
// - Cards overlap, each showing its top band; the front card (most recently used) is whole.
// - Tap a card: it springs up to the top, the rest drop into a pile below it, one after the other, and quick actions
//   appear. Tap it again to open; slide it sideways for the next card; pull it down, tap the pile or close to put it back.
// - Hold a card and move it to change the order; held still and let go, its menu opens.
// - Two cards with the same name show their last digits in the band that stays in sight.
// Made to be light: at rest a card has no animation of its own, so scrolling moves the page and nothing else. Each card
// is one picture on the graphics chip, movement is only position and size, and a tap redraws just the card it is about.
import { router } from "expo-router";
import { memo, useContext, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import Animated, { FadeIn, FadeOut, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useReducedMotion, useSharedValue, withDelay, withSpring, type SharedValue } from "react-native-reanimated";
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

const RISE = { mass: 1, stiffness: 260, damping: 23 }; // up and out: past its place once, then still
const HOME = { mass: 1, stiffness: 300, damping: 30 }; // back into the stack: no overshoot, cards must not show gaps
const FOLLOW = { duration: 360, dampingRatio: 0.8 };
/** How far a sideways slide has already changed the cards, before letting go (0 to 0.3). */
const early = (x: number, width: number) => { "worklet"; return Math.min(0.3, (Math.abs(x) / width) * 0.4); };
/** The cards are dealt in once, the first time the wallet is seen after opening Kozu. */
let dealt = false;

type Shared = Record<"sel" | "prev" | "swap" | "lift" | "drag" | "side" | "live" | "from" | "to" | "top" | "deal", SharedValue<number>>;
type Acts = { press(pos: number): void; long(pos: number): void; move(pos: number, dy: number): void; dismiss(velocity: number): void; turned(to: number): void; turn(dir: 1 | -1): void };

/** onMove: hold a card, drag it up or down, let go (ids of the card and the one whose place it takes). */
export function WalletStack({ cards, width, onMove, tags, due }: { cards: Card[]; width: number; onMove?: (fromId: string, toId: string) => void; /** A line under a card's name in place of its usual one: what is due on it. */ tags?: Record<string, string>; /** Cards with something to pay: their key in the bills. */ due?: Record<string, string> }) {
  const ctx = useContext(ScrollCtx);
  const reduced = useReducedMotion();
  const ch = width / CARD_RATIO;
  const peek = Math.round(ch * 0.3);
  const n = cards.length;
  const barH = ctx?.barH || 0;
  const stackY = useRef(0); // the stack's top inside the scroll content
  const s: Shared = {
    sel: useSharedValue(-1), lift: useSharedValue(0), // 0 = stacked, 1 = one card lifted
    // Changing the lifted card: `prev` goes back to the pile while `sel` rises, both driven by `swap`.
    prev: useSharedValue(-1), swap: useSharedValue(1),
    drag: useSharedValue(0), side: useSharedValue(0), // the finger on the lifted card, down and sideways
    live: useSharedValue(0), // the neighbour in the direction of the slide (1, -1), while the finger decides
    from: useSharedValue(-1), to: useSharedValue(-1), // hold and move: the held card and the slot it is over
    top: useSharedValue(0), // where the lifted card stands: the top of what is in sight when it was tapped
    deal: useSharedValue(dealt || reduced ? 1 : 0),
  };
  const sv = useRef(s).current;
  const [picked, setPicked] = useState(-1);
  useEffect(() => { if (n && !dealt) { dealt = true; sv.deal.set(withDelay(40, withSpring(1, { duration: 620, dampingRatio: 0.86 }))); } }, [n > 0]);
  // The new order is on screen: the cards already stand there, so letting go of the marks moves nothing.
  const ids = cards.map((c) => c.id).join();
  const landing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const landed = () => { clearTimeout(landing.current); sv.from.set(-1); sv.to.set(-1); };
  useEffect(() => {
    landed();
    // Other cards (a filter, one removed, the one just used moved to the front): nothing stays lifted.
    sv.sel.set(-1); sv.prev.set(-1); sv.swap.set(1); sv.lift.set(0); sv.drag.set(0); sv.side.set(0); sv.live.set(0);
    setPicked(-1);
    return () => clearTimeout(landing.current);
  }, [ids]);
  // The tab pager stands still while a card is up, so sliding the card never changes the tab.
  const up = picked >= 0 && picked < n;
  useEffect(() => { if (!up) return; useTabs.getState().setHold(true); return () => useTabs.getState().setHold(false); }, [up]);
  // Top-to-bottom order: oldest at the top, the front (most recent) card last and whole.
  const order = useMemo(() => [...cards].reverse(), [cards]);
  const marks = useMemo(() => {
    const names = order.map((c) => typeOf(c.cardType).face(c as any).title);
    return order.map((c, i) => (c.number && names.filter((x) => x === names[i]).length > 1 ? String(c.number).replace(/\s/g, "").slice(-4) : undefined));
  }, [order]);

  const open = (c: Card) => {
    router.push({ pathname: "/card/[id]", params: { id: c.id } });
    // The card's page notes that it was used, once it is up.
  };
  const putBack = (velocity = 0) => {
    haptic.tap();
    // The finger's own speed carries on into the spring, so a flick feels like a flick.
    sv.drag.set(reduced ? 0 : withSpring(0, { ...HOME, velocity }));
    sv.lift.set(reduced ? 0 : withSpring(0, HOME));
    setPicked(-1);
  };
  const copy = (c: Card) => copySecret(typeOf(c.cardType).fields.find((f) => f.key === "number")?.label || "Number", String(c.number).replace(/\s/g, ""));

  // The cards get functions that never change, so a tap does not redraw all of them.
  const now = useRef<Acts>(null as any);
  now.current = {
    press: (pos) => {
      if (picked === pos) return open(order[pos]);
      if (picked >= 0) return putBack();
      haptic.light();
      sv.live.set(0); sv.side.set(0); sv.drag.set(0); sv.prev.set(-1); sv.swap.set(1); sv.sel.set(pos);
      sv.top.set(Math.max(0, (ctx?.y.get() || 0) + barH + 8 - stackY.current));
      sv.lift.set(reduced ? 1 : withSpring(1, RISE));
      setPicked(pos);
    },
    long: (pos) => {
      const c = order[pos];
      if (!c) return;
      openMenu({ title: c.title || c.bank || typeOf(c.cardType).label, sub: typeOf(c.cardType).label, items: [
        { label: "Open", icon: "right", onPress: () => open(c) },
        ...(c.number ? [{ label: "Copy number", icon: "copy" as const, onPress: () => copy(c) }] : []),
        { label: "Edit", icon: "edit", onPress: () => router.push({ pathname: "/card-edit", params: { id: c.id } }) },
      ] });
    },
    move: (pos, dy) => {
      const to = slotFromDrag(pos, dy, peek, n);
      if (to === pos || !onMove) return landed();
      haptic.light();
      onMove(order[pos].id, order[to].id);
      landing.current = setTimeout(landed, 1500); // could not be saved: everyone back to their place
    },
    dismiss: putBack,
    // After a slide the cards are already moving (see `slide`); only the selection is left to tell React.
    turned: (to) => { haptic.light(); setPicked(to); },
    // For screen readers: the card in front next (left) or the one behind it (right).
    turn: (dir) => {
      const to = picked + dir;
      if (picked < 0 || to < 0 || to >= n) return;
      haptic.tap();
      sv.live.set(0); sv.side.set(0); sv.prev.set(picked); sv.sel.set(to); sv.swap.set(0);
      sv.swap.set(reduced ? 1 : withSpring(1, RISE));
      setPicked(to);
    },
  };
  const acts = useMemo<Acts>(() => ({
    press: (a) => now.current.press(a), long: (a) => now.current.long(a), move: (a, b) => now.current.move(a, b),
    dismiss: (a) => now.current.dismiss(a), turned: (a) => now.current.turned(a), turn: (a) => now.current.turn(a),
  }), []);

  // The action row stands under the lifted card and steps back while the card is being slid or pulled.
  const { drag, side, top } = sv;
  const actions = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, Math.max(Math.max(0, drag.get()) / 70, Math.abs(side.get()) / (width * 0.3))) * 0.85, transform: [{ translateY: top.get() + ch + 14 }] }));
  const restH = (n - 1) * peek + ch;
  const lifted = up ? order[picked] : null;
  return (
    <View onLayout={(e) => { stackY.current = e.nativeEvent.layout.y; }} style={{ height: up ? Math.max(restH, ch * 2 + 120 + n * 10) : restH }}>
      {order.map((c, pos) => (
        <StackCard key={c.id} c={c} pos={pos} n={n} width={width} ch={ch} peek={peek} s={sv} mark={marks[pos]} tag={tags?.[c.id]} acts={acts} reduced={reduced} picked={picked === pos} canMove={!!onMove && n > 1} />
      ))}
      {lifted ? (
        <Animated.View entering={FadeIn.delay(140).duration(160)} exiting={FadeOut.duration(90)} style={[{ position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", gap: 10, zIndex: 200 }, actions]}>
          <Button testID="lift-open" title="Open" icon="right" small style={{ flex: 1 }} onPress={() => open(lifted)} />
          {due?.[lifted.id] ? <Button testID="lift-pay" title="Pay bill" icon="upi" kind="secondary" small style={{ flex: 1 }} onPress={() => router.push({ pathname: "/bill/[key]", params: { key: due[lifted.id], pay: "1" } })} />
            : lifted.number ? <Button title="Copy number" icon="copy" kind="secondary" small style={{ flex: 1 }} onPress={() => copy(lifted)} /> : null}
          <IconButton icon="close" label="Put back" onPress={() => putBack()} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const StackCard = memo(function StackCard({ c, pos, n, width, ch, peek, s, mark, tag, acts, reduced, picked, canMove }: {
  c: Card; pos: number; n: number; width: number; ch: number; peek: number; s: Shared; mark?: string; tag?: string; acts: Acts; reduced: boolean; picked: boolean; canMove: boolean;
}) {
  const { sel, prev, swap, lift, drag, side, live, from, to: over, top, deal } = s;
  const my = useSharedValue(0);
  const moving = useSharedValue(0); // 1 while held
  // Where this card stands in the stack, in cards: its own place, or one step aside for the card being moved.
  const slot = useSharedValue(pos);
  useAnimatedReaction(() => {
    const f = from.get(), to = over.get();
    if (f < 0 || f === pos) return f === pos && !moving.get() && to >= 0 ? to : pos;
    return pos > f && pos <= to ? pos - 1 : pos < f && pos >= to ? pos + 1 : pos;
  }, (to, last) => { if (to !== last) slot.set(last == null || reduced ? to : withSpring(to, HOME)); }, [pos, reduced]);

  const gesture = useMemo(() => {
    const hold = (h: boolean) => { useTabs.getState().setHold(h); if (h) haptic.light(); };
    const move = Gesture.Pan()
      .enabled(canMove)
      .activateAfterLongPress(350)
      .onStart(() => {
        if (lift.get() > 0.01) return; // one is lifted: the pile is not sorted now
        moving.set(1); from.set(pos); over.set(pos); scheduleOnRN(hold, true);
      })
      .onUpdate((e) => {
        if (!moving.get()) return;
        my.set(e.translationY);
        const to = Math.max(0, Math.min(n - 1, pos + Math.round(e.translationY / peek)));
        if (to !== over.get()) { over.set(to); scheduleOnRN(haptic.tap); }
      })
      .onEnd((e) => {
        if (Math.abs(e.translationY) < 12 && Math.abs(e.translationX) < 12) { from.set(-1); over.set(-1); scheduleOnRN(acts.long, pos); return; }
        if (!moving.get()) return;
        // Its place is the slot under it from now on; what is left of the way it glides.
        const to = Math.max(0, Math.min(n - 1, pos + Math.round(e.translationY / peek)));
        over.set(to);
        slot.set(to);
        my.set(e.translationY - (to - pos) * peek);
        scheduleOnRN(acts.move, pos, e.translationY);
      })
      .onFinalize((_e, ok) => {
        if (!moving.get()) return;
        if (!ok) { from.set(-1); over.set(-1); }
        moving.set(0); my.set(withSpring(0, HOME)); scheduleOnRN(hold, false);
      });
    if (!picked) return move;
    const pan = Gesture.Pan()
      // Down only: an upward swipe stays with the page, so the list never feels stuck under a lifted card.
      .activeOffsetY(10)
      .failOffsetY(-6)
      .failOffsetX([-24, 24])
      .onUpdate((e) => { drag.set(e.translationY > 0 ? e.translationY : e.translationY * 0.2); })
      .onEnd((e) => {
        if (e.translationY > 90 || e.velocityY > 700) scheduleOnRN(acts.dismiss, e.velocityY);
        else drag.set(withSpring(0, { ...FOLLOW, velocity: e.velocityY }));
      });
    const slide = Gesture.Pan()
      .enabled(n > 1)
      .activeOffsetX([-14, 14])
      .failOffsetY([-14, 14])
      .onUpdate((e) => {
        const dir = e.translationX < 0 ? 1 : -1;
        const free = pos + dir >= 0 && pos + dir < n;
        live.set(free ? dir : 0);
        side.set(free ? e.translationX : e.translationX * 0.25);
      })
      .onEnd((e) => {
        const far = Math.abs(e.translationX) > width * 0.24 || Math.abs(e.velocityX) > 650;
        const same = Math.sign(e.translationX) === Math.sign(e.velocityX) || Math.abs(e.velocityX) < 200;
        const to = pos + (e.translationX < 0 ? 1 : -1);
        if (far && same && to >= 0 && to < n) {
          // Carry on from where the finger left the cards, here on the UI thread, so no frame is lost.
          prev.set(pos);
          sel.set(to);
          swap.set(reduced ? 1 : early(side.get(), width));
          if (!reduced) swap.set(withSpring(1, RISE));
          live.set(0);
          side.set(reduced ? 0 : withSpring(0, { ...HOME, velocity: e.velocityX }));
          scheduleOnRN(acts.turned, to);
        } else side.set(withSpring(0, { ...FOLLOW, velocity: e.velocityX }));
      });
    return Gesture.Race(pan, slide, move);
  }, [picked, canMove, pos, n, peek, width, reduced]);

  const style = useAnimatedStyle(() => {
    const d = deal.get() >= 1 ? 1 : Math.min(1, Math.max(0, deal.get() * (1 + n * 0.08) - pos * 0.08)); // dealt in from below, the front card last
    const rest = slot.get() * peek + (1 - d) * (140 + pos * 24) + my.get();
    const up = lift.get();
    const grown = 1 + 0.025 * Math.min(1, Math.abs(my.get()) / 12); // a held card comes a little nearer
    if (up === 0) return { transform: [{ translateX: 0 }, { translateY: rest }, { rotateZ: "0deg" }, { scale: grown }] };
    // Lifted: the chosen card at the top of the view, the rest in a shallow pile under it. Under a sliding finger the
    // neighbour already counts as rising, by as much as the slide has gone.
    const going = live.get();
    const s = sel.get() + going;
    const p = going ? sel.get() : prev.get(), w = going ? early(side.get(), width) : p < 0 ? 1 : swap.get();
    const at = (chosen: number) => { const o = pos < chosen ? pos : pos - 1; return chosen === pos ? 0 : ch + 84 + o * 10; };
    // How much this card is the lifted one: 1 at the top, 0 in the pile.
    const own = s === pos ? w : p === pos ? Math.max(0, 1 - w) : 0;
    const front = own > 0.5;
    const pull = Math.min(1, Math.max(0, drag.get()) / 180);
    // The pile falls one card after the other, those nearest the lifted card first; pulling that one down opens it again.
    const lag = front ? 0 : Math.min(0.3, Math.abs(pos - s) * 0.05);
    const l = lag ? Math.max(0, (up - lag) / (1 - lag)) * (1 - pull * 0.2) : up;
    const y = top.get() + (p < 0 ? at(s) : at(p) + (at(s) - at(p)) * w);
    const x = s === pos ? side.get() * w : p === pos ? side.get() : 0;
    const depth = (1 - own) * Math.min(1, l) * Math.max(0.03, 0.1 - Math.max(0, pos < s ? pos : pos - 1) * 0.008);
    return { transform: [{ translateX: x }, { translateY: rest + (y - rest) * l + (front ? drag.get() : 0) }, { rotateZ: `${(x / width) * 7}deg` }, { scale: grown * (front ? 1 - pull * 0.05 : 1) * (1 - depth) }] };
  });
  // The order changes a few times per gesture, not every frame, so it is kept apart from the movement.
  const level = useDerivedValue(() => {
    if (moving.get() || Math.abs(my.get()) > 0.5) return 150;
    if (lift.get() > 0.01) {
      const going = live.get(), s = sel.get() + going;
      const p = going ? sel.get() : prev.get(), w = going ? early(side.get(), width) : p < 0 ? 1 : swap.get();
      const own = s === pos ? w : p === pos && w < 1 ? 1 - w : 0;
      if (own > 0.5) return 100;
      if (own > 0) return 90;
    }
    return Math.round(slot.get());
  });
  const layer = useAnimatedStyle(() => ({ zIndex: level.get() }));
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[{ position: "absolute", top: 0, left: 0, width, height: ch }, layer, style]}>
        <Press testID={`card-${typeOf(c.cardType).id}-${n - 1 - pos}`} scaleTo={0.97} onPress={() => acts.press(pos)} onLongPress={canMove ? undefined : () => acts.long(pos)} accessibilityActions={picked ? [{ name: "increment", label: "Next card" }, { name: "decrement", label: "Previous card" }] : undefined}
          onAccessibilityAction={(e) => acts.turn(e.nativeEvent.actionName === "increment" ? 1 : -1)} accessibilityLabel={c.title || typeOf(c.cardType).label}>
          <WalletCard c={c} width={width} mark={mark} tag={tag} still layer={n <= 12} />
        </Press>
      </Animated.View>
    </GestureDetector>
  );
});
