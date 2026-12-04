// A tab screen: large title in the content that hands over to a small centred title in a
// translucent bar as you scroll (One UI / iOS large-title pattern), and an optional floating button.
import { createContext, ReactNode, useContext } from "react";
import { RefreshControl, View } from "react-native";
import Animated, { type SharedValue, FadeIn, FadeOut, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, Extrapolation } from "react-native-reanimated";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, IconName } from "./Icon";
import { IconButton, Press, T, haptic } from "./kit";
import { space, useTheme } from "./theme";
import { Logo } from "./Logo";

/** True inside the swipeable tabs: the tab bar already sits above the system bar, so screens skip that inset. */
export const InTabs = createContext(false);
/** The tab screen's scroll position and top bar height, for content that reacts to scrolling (the wallet stack). */
export const ScrollCtx = createContext<{ y: SharedValue<number>; barH: number } | null>(null);
const useBottom = () => {
  const insets = useSafeAreaInsets();
  return useContext(InTabs) ? 0 : insets.bottom;
};

export function Screen({ title, kicker, right, children, fab, refreshing, onRefresh, testID, header }: {
  title: string; kicker?: string; right?: ReactNode; children: ReactNode; fab?: ReactNode; refreshing?: boolean; onRefresh?: () => void; testID?: string; header?: ReactNode;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => y.set(e.contentOffset.y));
  const barStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.get(), [40, 70], [0, 1], Extrapolation.CLAMP) }));
  const bigStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.get(), [0, 50], [1, 0], Extrapolation.CLAMP) }));
  const barH = insets.top + 52;
  const bottom = useBottom();
  return (
    <View testID={testID} style={{ flex: 1, backgroundColor: t.bg }}>
      <Animated.ScrollView showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} progressViewOffset={-200} tintColor="transparent" colors={["transparent"]} progressBackgroundColor="transparent" style={{ backgroundColor: "transparent" }} /> : undefined}
        contentContainerStyle={{ paddingTop: barH, paddingHorizontal: space.l, paddingBottom: bottom + 120 }}
      >
        <Animated.View style={[{ paddingHorizontal: space.xs, marginBottom: space.l }, bigStyle]}>
          {kicker ? <T v="label" c="label2" style={{ textTransform: "uppercase", letterSpacing: 0.6 }}>{kicker}</T> : null}
          <T v="largeTitle" lines={1}>{title}</T>
        </Animated.View>
        {refreshing ? <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={{ alignItems: "center", marginBottom: space.m }}><Logo size={40} loading shadow={false} /></Animated.View> : null}
        {header}
        <ScrollCtx.Provider value={{ y, barH }}>{children}</ScrollCtx.Provider>
      </Animated.ScrollView>
      {/* Top bar: transparent at rest, frosted with a small title once scrolled */}
      <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: barH }}>
        <Animated.View pointerEvents="none" style={[{ position: "absolute", inset: 0 }, barStyle]}>
          <View style={{ flex: 1, backgroundColor: t.bg }} />
          <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 0.5, backgroundColor: t.sep }} />
        </Animated.View>
        <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: space.l }}>
          <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, right: 0, alignItems: "center" }, barStyle]}>
            <T v="headline">{title}</T>
          </Animated.View>
          <View style={{ flex: 1 }} />
          <View style={{ flexDirection: "row", gap: 8 }}>{right}</View>
        </View>
      </View>
      {fab}
    </View>
  );
}

/** Floating action button, bottom right, in thumb reach. Long press for the shortcut (voice). */
export function Fab({ icon = "add", onPress, onLongPress, label, testID }: { icon?: IconName; onPress: () => void; onLongPress?: () => void; label: string; testID?: string }) {
  const t = useTheme();
  const bottom = useBottom();
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", right: 20, bottom: bottom + 20 }}>
      <Press testID={testID} accessibilityRole="button" accessibilityLabel={label} scaleTo={0.92}
        onPress={() => { haptic.light(); onPress(); }}
        onLongPress={onLongPress ? () => { haptic.medium(); onLongPress(); } : undefined}
        delayLongPress={280}
        style={{ width: 64, height: 64, borderRadius: 22, borderCurve: "continuous", backgroundColor: t.accent, alignItems: "center", justifyContent: "center", boxShadow: t.dark ? "0 8px 24px rgba(232,195,106,0.28)" : "0 8px 20px rgba(184,134,43,0.35)" }}>
        <Icon name={icon} size={30} color={t.accentInk} />
      </Press>
    </View>
  );
}

/** Header for pushed screens: back, title, optional actions. One size everywhere. */
export function NavHeader({ title, right, onBack }: { title: string; right?: ReactNode; onBack?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 }}>
      <IconButton icon="back" label="Back" onPress={onBack || (() => router.back())} />
      <T v="title3" lines={1} style={{ flex: 1 }}>{title}</T>
      {right ? <View style={{ flexDirection: "row", gap: 8 }}>{right}</View> : null}
    </View>
  );
}
