// Home: Today, Khata, Wallet and Notes side by side, swiped like WhatsApp or Crizo.
// react-native-tab-view (MIT, React Navigation team) runs the native pager (react-native-pager-view).
// Everything that floats (the header buttons, the add button, the tab bar and the Ask orb) lives in one
// layer above the pages, so a swipe moves the pages but never shows two sets of buttons: each tab's
// buttons fade out and the next tab's fade in as the pager moves.
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Animated as RNAnimated, BackHandler, View, useWindowDimensions } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TabView, type SceneRendererProps } from "react-native-tab-view";
import { scheduleOnRN } from "react-native-worklets";
import Khata from "../features/tabs/khata";
import Notes from "../features/tabs/notes";
import Today from "../features/tabs/today";
import Wallet from "../features/tabs/wallet";
import { usePending } from "../lib/hooks";
import { noteTouch, openMenu } from "../ui/menu";
import { useNotesView, useTabs } from "../lib/tabs";
import { today } from "../lib/money";
import { writeDay } from "../features/DiaryFeed";
import { Icon, type IconName } from "../ui/Icon";
import { Press, T, haptic, usePrivacy, useStretch } from "../ui/kit";
import { InTabs } from "../ui/Screen";
import { Glass, GlassTarget, useGlass } from "../ui/Glass";
import { BlurTargetView } from "expo-blur";
import { Boundary, ErrorScreen } from "../ui/ErrorScreen";
import { springs, font, useTheme } from "../ui/theme";

type R = { key: string; title: string; icon: IconName; color: string };
/** Each tab wears its own colour: Today gold, Khata green, Wallet blue, Notes amber. */
const ROUTES: R[] = [
  { key: "today", title: "Today", icon: "today", color: "#B8862B" },
  { key: "khata", title: "Khata", icon: "khata", color: "#2F9E6B" },
  { key: "wallet", title: "Wallet", icon: "wallet", color: "#3E6AE1" },
  { key: "notes", title: "Notes", icon: "notes", color: "#E07B1A" },
];
// Memoized pages: switching tabs, a finger on the week strip or the writing flag re-render the pager, not every page.
const SCENES: Record<string, React.ComponentType> = { today: memo(Today), khata: memo(Khata), wallet: memo(Wallet), notes: memo(Notes) };

export const TAB_BAR_H = 64;
/** A broken home page shows "Try again" instead of closing the app. */
export { ErrorScreen as ErrorBoundary };

export default function Home() {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const index = useTabs((s) => s.index);
  const hold = useTabs((s) => s.hold);
  const go = useTabs((s) => s.go);
  const last = useRef(index);
  const targets = useRef(Object.fromEntries(ROUTES.map((r) => [r.key, { current: null }])) as Record<string, React.RefObject<any>>).current;
  const glassTarget = useMemo(() => ({ ref: targets[ROUTES[index].key], id: ROUTES[index].key }), [index]);

  // Back walks through the last three pages you visited, then Today, then leaves the app.
  const history = useRef<number[]>([index]);
  const goingBack = useRef(false);
  useEffect(() => {
    if (last.current !== index) haptic.tap(); // one tick per page change, tap or swipe
    last.current = index;
    if (goingBack.current) goingBack.current = false;
    else if (history.current[history.current.length - 1] !== index) history.current = [...history.current.filter((i) => i !== index), index].slice(-4);
  }, [index]);
  // Only while the home is on screen: on a pushed screen, Back closes that screen as usual.
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (useTabs.getState().index !== 0) { history.current = [0]; goingBack.current = true; go(0); return true; }
      return false;
    });
    return () => sub.remove();
  }, []));

  return (
    <InTabs.Provider value>
    <GlassTarget.Provider value={glassTarget}>
      <TabView
        navigationState={{ index, routes: ROUTES }}
        onIndexChange={go}
        renderScene={({ route }) => {
          const S = SCENES[route.key];
          // Each page is what the glass tab bar blurs (Android: expo-blur samples a BlurTargetView).
          return <BlurTargetView ref={targets[route.key] as any} style={{ flex: 1 }}><Boundary><S /></Boundary></BlurTargetView>;
        }}
        renderTabBar={(p) => <Chrome {...p} index={index} onPick={go} />}
        tabBarPosition="bottom"
        initialLayout={{ width }}
        lazy
        lazyPreloadDistance={1}
        overScrollMode="never"
        swipeEnabled={!hold}
        style={{ backgroundColor: t.bg }}
      />
    </GlassTarget.Provider>
    </InTabs.Provider>
  );
}

type Btn = { testID: string; icon: IconName; label: string; onPress: () => void; onLongPress?: () => void; quick?: Quick[] };

/** The floating layer: header buttons (top right), the add button and the tab bar with Ask. */
function Chrome(p: SceneRendererProps & { index: number; onPick: (i: number) => void }) {
  const diary = useNotesView((s) => s.view === "diary");
  const hide = usePrivacy((s) => s.hide);
  const togglePrivacy = usePrivacy((s) => s.toggle);
  const settings: Btn = { testID: "settings", icon: "settings", label: "Settings", onPress: () => router.push("/settings") };
  const search: Btn = { testID: "search", icon: "search", label: "Search", onPress: () => router.push("/search") };
  const top: Btn[][] = [
    [search, { testID: "privacy", icon: hide ? "eyeOff" : "eye", label: hide ? "Show amounts" : "Hide amounts", onPress: togglePrivacy }, settings],
    [search, { testID: "new-page", icon: "add", label: "New page", onPress: () => router.push("/page-edit") }, settings],
    [search, settings],
    [search, settings],
  ];
  const fab: Btn[] = [
    { testID: "fab", icon: "add", label: "Add", onPress: () => router.push("/capture"), quick: [
      { icon: "mic", label: "Speak it", run: () => router.push({ pathname: "/capture", params: { voice: "1" } }) },
      { icon: "notes", label: "Write it", run: () => router.push({ pathname: "/capture", params: { write: "1" } }) },
      { icon: "diary", label: "Diary", run: () => router.push({ pathname: "/diary/[date]", params: { date: "today" } }) },
      { icon: "qr", label: "Scan a QR code", run: () => router.push({ pathname: "/qr", params: { mode: "view" } }) },
      { icon: "count", label: "Count cash", run: () => router.push("/count") },
      { icon: "edit", label: "Type it in", run: () => router.push({ pathname: "/entry", params: { kind: "expense" } }) },
    ] },
    { testID: "khata-fab", icon: "add", label: "Add entry", onPress: () => router.push("/capture"), quick: [
      { icon: "mic", label: "Speak it", run: () => router.push({ pathname: "/capture", params: { voice: "1" } }) },
      { icon: "notes", label: "Write it", run: () => router.push({ pathname: "/capture", params: { write: "1" } }) },
      { icon: "move", label: "Give or take", run: () => router.push({ pathname: "/entry", params: { kind: "transfer" } }) },
      { icon: "people", label: "New page", run: () => router.push("/page-edit") },
    ] },
    { testID: "add-card", icon: "card", label: "Add card", onPress: () => router.push("/card-new"), quick: [
      { icon: "scan", label: "Scan a card", run: () => router.push("/card-new") },
      { icon: "lock", label: "Passwords", run: () => router.push("/passwords") },
    ] },
    { testID: "new-note", icon: "edit", label: diary ? "Write in the diary" : "New note", onPress: () => (diary ? writeDay(today()) : router.push("/note/new")), quick: [
      { icon: "checklist", label: "Checklist", run: () => router.push({ pathname: "/note/[id]", params: { id: "new", tpl: "check" } }) },
      { icon: "copy", label: "Templates", run: () => router.push("/note-new") },
      { icon: "cart", label: "Shopping", run: () => router.push({ pathname: "/note/[id]", params: { id: "new", tpl: "shop" } }) },
    ] },
  ];
  return (
    <>
      <TopButtons position={p.position} index={p.index} groups={top} />
      <FabFloat position={p.position} index={p.index} btns={fab} />
      <TabBar {...p} />
    </>
  );
}

/** Opacity for things that belong to the current tab: fades out as the pager leaves it. */
const own = (position: RNAnimated.AnimatedInterpolation<number>, i: number) =>
  position.interpolate({ inputRange: [i - 1, i - 0.45, i, i + 0.45, i + 1], outputRange: [0, 0, 1, 0, 0], extrapolate: "clamp" });

function TopButtons({ position, index, groups }: { position: any; index: number; groups: Btn[][] }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const g = groups[index] || [];
  const [wave, setWave] = useState([0, 0, 0]);
  if (!g.length) return null;
  return (
    <RNAnimated.View key={index} pointerEvents="box-none" style={{ position: "absolute", top: insets.top + 6, right: Math.max(16, (width - 760) / 2 + 16), opacity: own(position, index) }}>
      <View style={{ flexDirection: "row", gap: 2, padding: 3, borderRadius: 26 }}>
        <Glass live radius={26} wave={wave} style={{ position: "absolute", inset: 0 }} />
        {g.map((b, i) => (
          <Press key={b.testID} testID={b.testID} accessibilityLabel={b.label} scaleTo={0.88} hitSlop={4}
            onPressIn={() => setWave((w) => [w[0] + 1, 25 + i * 46, 25])} onPress={() => { haptic.tap(); b.onPress(); }}
            style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" }}>
            <Icon name={b.icon} size={21} color={t.label} />
          </Press>
        ))}
      </View>
    </RNAnimated.View>
  );
}

/** The page's colour on dark glass is lifted a little, or blue on blue would vanish. */
const tone = (c: string, t: ReturnType<typeof useTheme>) => (t.glass && t.dark ? ({ "#3E6AE1": "#9DB9FF", "#2F9E6B": "#6BE3AB", "#B8862B": "#F4CD74", "#E07B1A": "#FFB673" } as Record<string, string>)[c] || c : c);
/** Glass: a lit top edge on the tab's colour. Classic: the plain colour. */
const fabLook = (t: ReturnType<typeof useTheme>) => (t.glass
  ? { boxShadow: `inset 0px 1px 0px rgba(255,255,255,0.55), inset 0px 0px 0px 1px rgba(255,255,255,0.20), 0px 8px 20px -4px rgba(0,0,0,${t.dark ? 0.6 : 0.28})` }
  : { boxShadow: `0px 4px 10px rgba(0,0,0,${t.dark ? 0.5 : 0.14})` }) as object;

function FabFloat({ position, index, btns }: { position: any; index: number; btns: Btn[] }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const b = btns[index];
  const color = ROUTES[index].color;
  const writing = useTabs((s) => s.writing);
  const wet = useGlass().blur; // tinted water; plain colour where blur is off
  if (!b || (writing && index === 0)) return null;
  const o = own(position, index);
  const scale = o.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });
  return (
    <RNAnimated.View key={index} pointerEvents="box-none" style={{ position: "absolute", right: Math.max(18, (width - 760) / 2 + 18), bottom: insets.bottom + 10 + TAB_BAR_H + 16, opacity: o, transform: [{ scale }] }}>
      {b.quick ? (
        <QuickHold testID={b.testID} label={b.label} items={b.quick} size={60} onTap={() => { haptic.light(); b.onPress(); }}>
          <View key={wet ? "wet" : "plain"} style={{ width: 60, height: 60, borderRadius: 20, borderCurve: "continuous", backgroundColor: wet ? "transparent" : color, alignItems: "center", justifyContent: "center", ...(wet ? {} : fabLook(t)) }}>
            {wet ? <Glass live radius={20} tint={color + "D9"} style={{ position: "absolute", inset: 0 }} /> : null}
            <Icon name={b.icon} size={28} color="#fff" weight="bold" />
          </View>
        </QuickHold>
      ) : (
        <Press key={wet ? "wet" : "plain"} testID={b.testID} accessibilityRole="button" accessibilityLabel={b.label} scaleTo={0.9}
          onPress={() => { haptic.light(); b.onPress(); }}
          onLongPress={b.onLongPress ? () => { haptic.medium(); b.onLongPress!(); } : undefined}
          delayLongPress={280}
          style={{ width: 60, height: 60, borderRadius: 20, borderCurve: "continuous", backgroundColor: wet ? "transparent" : color, alignItems: "center", justifyContent: "center", ...(wet ? {} : fabLook(t)) }}>
            {wet ? <Glass live radius={20} tint={color + "D9"} style={{ position: "absolute", inset: 0 }} /> : null}
          <Icon name={b.icon} size={28} color="#fff" weight="bold" />
        </Press>
      )}
    </RNAnimated.View>
  );
}

/** A floating glass pill of tabs (slide a finger along it: the capsule follows, ticks on each tab,
 *  and lifting selects, as in Crizo) and the Ask orb beside it. */
function TabBar({ position, index, onPick }: SceneRendererProps & { index: number; onPick: (i: number) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const pending = usePending();
  const side = 14, gap = 10, ask = TAB_BAR_H, inner = 4;
  // Phones: the bar spans the width. Tablets and unfolded phones: a centred bar of phone size.
  const pillW = Math.min(width - side * 2 - gap - ask, 460);
  const itemW = (pillW - inner * 2) / ROUTES.length;
  const x = position.interpolate({ inputRange: ROUTES.map((_, i) => i), outputRange: ROUTES.map((_, i) => inner + i * itemW) });
  // Reference tabs: the resting capsule is neutral (white / dark grey); the route colour stays on the icon and label.
  const capColor = t.glass && t.dark ? "rgba(255,255,255,0.13)" : t.thumb;
  const [hover, setHover] = useState<number | null>(null);
  const hx = useSharedValue(0);
  const lift = useSharedValue(0);
  const lastTab = useSharedValue(-1);
  const tick = (i: number) => { haptic.tap(); setHover(i); };
  // Water: a ring runs out from the tab that was picked, and the capsule stretches like a drop on its way there.
  const [wave, setWave] = useState([0, 0, 0]);
  const wet = useGlass().blur;
  const half = ROUTES.slice(1).flatMap((_, i) => [i + 0.5, i + 1]);
  const drop = (mid: number) => position.interpolate({ inputRange: [0, ...half], outputRange: [1, ...half.map((v) => (v % 1 ? mid : 1))], extrapolate: "clamp" });
  const pull = useStretch(hx, itemW, wet);
  const pick = (i: number) => { setHover(null); setWave((w) => [w[0] + 1, inner + (i + 0.5) * itemW, TAB_BAR_H / 2]); if (i !== index) onPick(i); };
  const at = (px: number) => { "worklet"; return Math.max(0, Math.min(ROUTES.length - 1, Math.floor((px - inner) / itemW))); };
  // A tap picks at once; a sideways slide (past 6 px) moves a lens across the tabs and picks on release.
  const tap = Gesture.Tap().maxDuration(600).onEnd((e, ok) => { if (ok) scheduleOnRN(pick, at(e.x)); });
  const pan = Gesture.Pan()
    .activeOffsetX([-6, 6])
    .failOffsetY([-14, 14])
    // The lens follows the finger itself (clamped to the bar), ticks as it crosses a tab, and on release travels
    // to the nearest tab before melting back into the resting capsule (reference springs 40/1, 14/0.75).
    .onStart((e) => { const i = at(e.x); hx.set(inner + i * itemW); lift.set(withSpring(1, springs.press)); scheduleOnRN(setHover, i); })
    .onUpdate((e) => {
      const px = Math.max(inner, Math.min(inner + (ROUTES.length - 1) * itemW, e.x - itemW / 2));
      hx.set(withSpring(px, springs.follow));
      const i = at(e.x);
      if (i !== lastTab.get()) { lastTab.set(i); scheduleOnRN(tick, i); }
    })
    .onEnd((e) => { const i = at(e.x); hx.set(withSpring(inner + i * itemW, springs.travel)); scheduleOnRN(pick, i); })
    .onFinalize(() => { lastTab.set(-1); lift.set(withSpring(0, springs.travel)); scheduleOnRN(setHover, null); });
  const gesture = Gesture.Race(pan, tap);
  // Grows 12% wider and 35% taller at full lift, past the bar's edge, like the reference lens.
  const lens = useAnimatedStyle(() => ({ opacity: Math.min(1, lift.get() * 1.4), transform: [{ translateX: hx.get() }, { scaleX: 1 + 0.12 * lift.get() + 0.22 * pull.get() }, { scaleY: 1 + 0.35 * lift.get() - 0.2 * pull.get() }] }));
  const shadow = t.dark ? "0 8px 28px rgba(0,0,0,0.6)" : "0 8px 28px rgba(0,0,0,0.12)";
  const focus = hover ?? index;
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingBottom: insets.bottom + 10, paddingHorizontal: side, flexDirection: "row", alignItems: "center", justifyContent: "center", gap }}>
      {/* Soft fade so content never ends hard against the floating bar */}
      <LinearGradient pointerEvents="none" colors={[t.bg + "00", t.bg + "F2"]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: insets.bottom + 10 + TAB_BAR_H + 24 }} />
      <GestureDetector gesture={gesture}>
        <View collapsable={false} style={{ width: pillW, height: TAB_BAR_H }}>
        <Glass live strong wave={wave} radius={TAB_BAR_H / 2} style={{ width: pillW, height: TAB_BAR_H }}>
        <View accessibilityRole="tablist" style={{ flex: 1, flexDirection: "row", paddingHorizontal: inner }}>
          <RNAnimated.View pointerEvents="none" style={{ position: "absolute", top: inner, left: 0, width: itemW, height: TAB_BAR_H - inner * 2, borderRadius: (TAB_BAR_H - inner * 2) / 2, backgroundColor: capColor, opacity: hover === null ? 1 : 0, transform: wet ? [{ translateX: x }, { scaleX: drop(1.3) }, { scaleY: drop(0.84) }] : [{ translateX: x }],
            boxShadow: t.dark ? undefined : "0 2px 8px rgba(0,0,0,0.08)" }} />
          {ROUTES.map((r, i) => {
            const on = focus === i;
            return (
              <View key={r.key} collapsable={false} testID={`tab-${r.key}`} accessibilityRole="tab" accessibilityState={{ selected: index === i }} accessibilityLabel={r.title}
                style={{ width: itemW, alignItems: "center", justifyContent: "center", gap: 1 }}>
                <View style={{ transform: [{ scale: hover === i ? 1.12 : 1 }] }}>
                  <Icon name={r.icon} size={23} color={on ? tone(r.color, t) : t.glass ? t.label : t.label2} weight={on ? "fill" : "regular"} />
                  {r.key === "today" && pending.length ? (
                    <View style={{ position: "absolute", top: -4, right: -10, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: t.red, alignItems: "center", justifyContent: "center" }}>
                      <T style={{ color: "#fff", fontFamily: font.semibold, fontSize: 11 }}>{pending.length > 99 ? "99+" : String(pending.length)}</T>
                    </View>
                  ) : null}
                </View>
                <T style={{ fontFamily: on ? font.semibold : font.medium, fontSize: 11, color: t.glass || on ? t.label : t.label2, ...(t.glass ? { textShadowColor: t.dark ? "rgba(0,0,0,0.55)" : "rgba(255,255,255,0.8)", textShadowRadius: 5 } : {}) }}>{r.title}</T>
              </View>
            );
          })}
        </View>
        </Glass>
        {/* The lens rides above the glass so it can bulge past the bar's edge. */}
        <Animated.View pointerEvents="none" style={[{ position: "absolute", top: inner, left: 0, width: itemW, height: TAB_BAR_H - inner * 2, borderRadius: (TAB_BAR_H - inner * 2) / 2,
          backgroundColor: t.dark ? "rgba(255,255,255,0.07)" : "rgba(255,255,255,0.10)", borderWidth: 1, borderColor: t.dark ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.85)",
          boxShadow: t.dark ? "0 10px 26px rgba(0,0,0,0.5)" : "0 10px 26px rgba(20,20,40,0.16)" }, lens]} />
        </View>
      </GestureDetector>
      <AskOrb size={ask} />
    </View>
  );
}

/** Ask: a gold disc with a soft shadow (no glow). Tap to chat with your AI, hold to ask by voice. */
function AskOrb({ size }: { size: number }) {
  const t = useTheme();
  return (
    <QuickHold testID="tab-ask" label="Kozu AI" size={size} onTap={() => { haptic.tap(); router.push("/ask"); }} items={[
      { icon: "mic", label: "Talk to Kozu AI", run: () => router.push({ pathname: "/ask", params: { voice: "1" } }) },
      { icon: "photo", label: "Ask about a photo", run: () => router.push({ pathname: "/ask", params: { photo: "1" } }) },
      { icon: "add", label: "Speak an entry", run: () => router.push({ pathname: "/capture", params: { voice: "1" } }) },
      { icon: "lock", label: "Passwords", run: () => router.push("/passwords") },
    ]}>
      <View style={{ width: size, height: size, borderRadius: size / 2, boxShadow: t.dark ? "0 6px 16px rgba(0,0,0,0.55)" : "0 6px 16px rgba(0,0,0,0.16)" }}>
        <View style={{ backgroundColor: "#B8862B", flex: 1, borderRadius: size / 2, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.22)" }}>
          <Icon name="ask" size={26} color="#fff" weight="fill" />
        </View>
      </View>
    </QuickHold>
  );
}

type Quick = { icon: IconName; label: string; run: () => void };
const QROW = 54;

/** Tap to open; hold and slide up to a quick action, lift to run it. Lifting anywhere else closes.
 *  Only a small stack of pills right above the finger appears: no sheet, no dimmed screen. */
function QuickHold({ items, onTap, size, label, testID, children }: { items: Quick[]; onTap: () => void; size: number; label: string; testID?: string; children: React.ReactNode }) {
  const [shown, setShown] = useState(false);
  const open = useSharedValue(0);
  const hover = useSharedValue(-1);
  const active = useSharedValue(0);
  const press = useSharedValue(1);
  const slid = useSharedValue(false);
  const show = () => { setShown(true); haptic.medium(); };
  const tick = () => haptic.tap();
  const finish = (i: number, slid: boolean) => {
    if (i >= 0 && items[i]) { haptic.light(); items[i].run(); }
    // Held and let go without sliding: the same choices stay open to be tapped.
    else if (!slid) openMenu({ title: label, items: items.map((x) => ({ label: x.label, icon: x.icon, onPress: x.run })) });
    setTimeout(() => setShown(false), 160);
  };
  const tap = Gesture.Tap().maxDuration(260)
    .onBegin(() => { press.set(withTiming(0.92, { duration: 100 })); })
    .onEnd((_e, ok) => { if (ok) scheduleOnRN(onTap); })
    .onFinalize(() => { if (!active.get()) press.set(withTiming(1, { duration: 140 })); });
  const pan = Gesture.Pan().activateAfterLongPress(260)
    .onStart((e) => {
      active.set(1);
      slid.set(false);
      scheduleOnRN(noteTouch, e.absoluteX, e.absoluteY);
      hover.set(-1);
      press.set(withTiming(0.92, { duration: 100 }));
      open.set(withSpring(1, { duration: 280, dampingRatio: 0.82 }));
      scheduleOnRN(show);
    })
    .onUpdate((e) => {
      // Rows stack upward from just above the button; sideways drift up to a row's width still counts.
      const i = Math.floor((-e.translationY - size * 0.5) / QROW);
      const n = i >= 0 && i < items.length && e.translationX < 40 && e.translationX > -260 ? i : -1;
      if (Math.abs(e.translationX) + Math.abs(e.translationY) > 24) slid.set(true);
      if (n !== hover.get()) { hover.set(n); if (n >= 0) scheduleOnRN(tick); }
    })
    .onFinalize(() => {
      if (!active.get()) return;
      const i = hover.get();
      active.set(0);
      hover.set(-1);
      press.set(withTiming(1, { duration: 140 }));
      open.set(withTiming(0, { duration: 140 }));
      scheduleOnRN(finish, i, slid.get());
    });
  const g = Gesture.Race(pan, tap);
  const btn = useAnimatedStyle(() => ({ transform: [{ scale: press.get() }] }));
  return (
    <View>
      {shown ? (
        <View pointerEvents="none" style={{ position: "absolute", right: 0, bottom: size + 10, width: 220, gap: 6, alignItems: "flex-end" }}>
          {items.map((it, i) => <QuickRow key={it.label} item={it} i={i} n={items.length} open={open} hover={hover} />).reverse()}
        </View>
      ) : null}
      <GestureDetector gesture={g}>
        <Animated.View testID={testID} accessible accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Hold for more"
          accessibilityActions={items.map((x) => ({ name: x.label, label: x.label }))}
          onAccessibilityAction={(e) => items.find((x) => x.label === e.nativeEvent.actionName)?.run()}
          style={btn}>
          {children}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

function QuickRow({ item, i, n, open, hover }: { item: Quick; i: number; n: number; open: any; hover: any }) {
  const t = useTheme();
  const st = useAnimatedStyle(() => {
    // Nearest row first, the rest follow a few ms behind; the row under the finger grows a little.
    const o = Math.max(0, Math.min(1, open.get() * (1 + (n - i) * 0.12) - i * 0.08));
    const on = hover.get() === i;
    return {
      opacity: o,
      transform: [{ translateY: (1 - o) * 14 }, { scale: (0.94 + o * 0.06) * (on ? 1.04 : 1) }],
      backgroundColor: on ? t.accent : "rgba(0,0,0,0)",
    };
  });
  const txt = useAnimatedStyle(() => ({ color: hover.get() === i ? t.accentInk : t.label }));
  return (
    <Animated.View style={[{ height: QROW - 6, paddingHorizontal: 16, borderRadius: (QROW - 6) / 2, flexDirection: "row", alignItems: "center", gap: 10 }, st]}>
      <Glass live radius={(QROW - 6) / 2} style={{ position: "absolute", inset: 0, zIndex: -1 }} />
      <Icon name={item.icon} size={20} color={t.accent} />
      <Animated.Text style={[{ fontFamily: font.semibold, fontSize: 16 }, txt]}>{item.label}</Animated.Text>
    </Animated.View>
  );
}
