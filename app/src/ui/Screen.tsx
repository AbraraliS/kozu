// A tab screen: large title in the content that hands over to a small centred title in a
// translucent bar as you scroll (One UI / iOS large-title pattern), and an optional floating button.
import { createContext, ReactNode, useContext } from "react";
import { RefreshControl, View, useWindowDimensions } from "react-native";
import Animated, { type SharedValue, FadeIn, FadeOut, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, Extrapolation } from "react-native-reanimated";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, IconName } from "./Icon";
import { IconButton, Press, T, haptic } from "./kit";
import { Page } from "./Page";
import { space, useTheme } from "./theme";
import { Logo } from "./Logo";
import { LinearGradient } from "expo-linear-gradient";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";

// Inputs on tab pages (Write your day, search) scroll above the keyboard.
const AwareScroll = Animated.createAnimatedComponent(KeyboardAwareScrollView);

/** True inside the swipeable tabs: the tab bar already sits above the system bar, so screens skip that inset. */
export const InTabs = createContext(false);
/** The tab screen's scroll position and top bar height, for content that reacts to scrolling (the wallet stack). */
export const ScrollCtx = createContext<{ y: SharedValue<number>; barH: number } | null>(null);
/** Room below the content: inside the tabs the floating tab bar sits over the page, so leave its height. */
const useBottom = () => {
  const insets = useSafeAreaInsets();
  return useContext(InTabs) ? insets.bottom + 74 : insets.bottom;
};

export function Screen({ title, kicker, right, children, fab, refreshing, onRefresh, testID, header, onTitlePress, titleLabel, topButtons = 2 }: {
  title: string; kicker?: string; right?: ReactNode; children: ReactNode; fab?: ReactNode; refreshing?: boolean; onRefresh?: () => void; testID?: string; header?: ReactNode;
  /** Inside the tabs: how many round buttons float top right, so the small title never slides under them. */ topButtons?: number;
  /** Makes the large title a button (Today: opens the calendar). */ onTitlePress?: () => void; titleLabel?: string;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => y.set(e.contentOffset.y));
  const barStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.get(), [40, 70], [0, 1], Extrapolation.CLAMP) }));
  const bigStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.get(), [0, 50], [1, 0], Extrapolation.CLAMP) }));
  const barH = insets.top + 52;
  const bottom = useBottom();
  // Inside the tabs, header buttons and the add button live in the home's floating layer instead.
  const inTabs = useContext(InTabs);
  const { width } = useWindowDimensions();
  // Width the floating buttons take (44 each, 2 apart, 3 padding each side) plus a gap; the small title stays left of it.
  const room = topButtons * 44 + (topButtons - 1) * 2 + 6 + 12;
  const titleMax = Math.max(80, Math.min(width, 760) - space.l * 2 - room);
  return (
    <Page testID={testID}>
      <AwareScroll showsVerticalScrollIndicator={false} bottomOffset={40}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} progressViewOffset={-200} tintColor="transparent" colors={["transparent"]} progressBackgroundColor="transparent" style={{ backgroundColor: "transparent" }} /> : undefined}
        contentContainerStyle={{ paddingTop: barH, paddingHorizontal: space.l, paddingBottom: bottom + 120, width: "100%", maxWidth: 760, alignSelf: "center" }}
      >
        <Animated.View style={[{ paddingHorizontal: space.xs, marginBottom: space.l }, bigStyle]}>
          {onTitlePress ? (
            <Press testID="title-press" onPress={onTitlePress} scaleTo={0.97} accessibilityRole="button" accessibilityLabel={titleLabel || title} style={{ alignSelf: "flex-start" }}>
              {kicker ? <T v="label" c="label2" style={{ textTransform: "uppercase", letterSpacing: 0.6 }}>{kicker}</T> : null}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <T v="largeTitle" lines={1}>{title}</T>
                <Icon name="down" size={20} color={t.label3} />
              </View>
            </Press>
          ) : (
            <>
              {kicker ? <T v="label" c="label2" style={{ textTransform: "uppercase", letterSpacing: 0.6 }}>{kicker}</T> : null}
              <T v="largeTitle" lines={1}>{title}</T>
            </>
          )}
        </Animated.View>
        {refreshing ? <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={{ alignItems: "center", marginBottom: space.m }}><Logo size={40} loading shadow={false} /></Animated.View> : null}
        {header}
        <ScrollCtx.Provider value={{ y, barH }}>{children}</ScrollCtx.Provider>
      </AwareScroll>
      {/* Top bar: transparent at rest, frosted with a small title once scrolled */}
      <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, height: barH }}>
        {/* No hard white bar: the page fades out under the status bar, and the title floats in its own capsule */}
        <Animated.View pointerEvents="none" style={[{ position: "absolute", left: 0, right: 0, top: 0, height: barH + 22 }, barStyle]}>
          <LinearGradient colors={[t.bg, t.bg, t.bg + "00"]} locations={[0, 0.68, 1]} style={{ flex: 1 }} />
        </Animated.View>
        <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 52, flexDirection: "row", alignItems: "center", paddingHorizontal: space.l }}>
          <Animated.View pointerEvents="none" style={[inTabs
            ? { position: "absolute", left: space.l, alignItems: "flex-start" }
            : { position: "absolute", left: 0, right: 0, alignItems: "center" }, barStyle]}>
            <View style={{ maxWidth: inTabs ? titleMax : undefined, paddingHorizontal: 16, height: 36, borderRadius: 18, justifyContent: "center", backgroundColor: t.surface, ...(t.glass ? t.rim : { borderWidth: 0.5, borderColor: t.sep, boxShadow: t.liftHigh }) }}>
              <T v="headline" lines={1}>{title}</T>
            </View>
          </Animated.View>
          <View style={{ flex: 1 }} />
          {inTabs ? null : <View style={{ flexDirection: "row", gap: 8 }}>{right}</View>}
        </View>
      </View>
      {inTabs ? null : fab}
    </Page>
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
        style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: t.accent, alignItems: "center", justifyContent: "center", boxShadow: t.liftHigh }}>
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

/** The top of a pushed page: back, the title beside it, buttons at the end. The same on every page. */
export function TopBar(p: { title: string; right?: ReactNode; onBack?: () => void }) {
  const insets = useSafeAreaInsets();
  return <View style={{ paddingTop: insets.top + 8, paddingHorizontal: space.l, paddingBottom: 4 }}><NavHeader {...p} /></View>;
}
