import { setSmsAlerts } from "../../modules/kosh-sms";
import { takeWidgetAction } from "../../modules/kosh-widget";
import Onboarding from "../features/Onboarding";
import { Intro } from "../ui/Intro";
import { setHapticsOn } from "../ui/kit";
import { useAutoTidy } from "../lib/useAutoTidy";
import { useUpdate } from "../lib/updateStore";
import { cleanUpdates } from "../lib/installer";
import "../lib/polyfills";
import "../lib/native";
import { router, Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { blockScreen, loadScreenGuard, useScreenGuard } from "../lib/screenguard";
import * as SystemUI from "expo-system-ui";
import { useEffect, useMemo, useRef } from "react";
import { AppState, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { sqliteStore } from "../lib/db";
import { startAutoSync } from "../lib/autosync";
import { dues } from "../lib/khata";
import { today } from "../lib/money";
import { useTabs } from "../lib/tabs";
import { useBills } from "../lib/billstore";
import { inIndia } from "../lib/currency";
import { checkMailQuietly } from "../lib/mailstore";
import { planReminders } from "../lib/notify";
import { doneShared, takeShared } from "../lib/sharedfile";
import * as Notifications from "expo-notifications";
import { setStore, useVault, awayAllowed } from "../lib/vault";
import { DEFAULT_LOCK_MIN, saveSettings, useBalances, useCards, useHoldings, useIpos, useNotes, useSettings } from "../lib/hooks";
import Lock from "../features/Lock";
import RecoverySheet from "../features/RecoverySheet";
import { ToastHost, toast } from "../ui/toast";
import { safeNotificationRoute } from "../lib/deeplink";
import { deviceRisk } from "../../modules/kosh-crypto";

// Soft warning, once per app start: a rooted or debugged phone can read what Kozu shows. Hints only (easy to
// hide), so nothing is blocked. Debug builds are always debuggable and often on an emulator: no warning there.
let riskShown = false;
function warnRiskyPhone() {
  if (riskShown || __DEV__) return;
  riskShown = true;
  const r = deviceRisk();
  if (r.includes("root") || r.includes("debugger")) toast("This phone looks rooted or debugged. Other apps may read what Kozu shows.", { error: true });
}
import { ErrorScreen } from "../ui/ErrorScreen";
/** Any screen that breaks shows "Try again" instead of closing the app (expo-router ErrorBoundary). */
export { ErrorScreen as ErrorBoundary };
import { useTheme } from "../ui/theme";
import { BlurTargetView } from "expo-blur";
import { GlassTarget } from "../ui/Glass";
import { OverlayHost } from "../ui/Overlay";
import { MenuHost, noteLift, noteMove, noteTouch } from "../ui/menu";
import { Bounce } from "../../modules/kosh-display/Bounce";
import { loadLook } from "../lib/appearance";

loadLook();

setStore(sqliteStore);
// The native splash stays until the vault knows whether it is new or locked, then fades into the
// lock screen, where the mark draws itself.
SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 250, fade: true });

export default function Root() {
  const t = useTheme();
  const status = useVault((s) => s.status);
  // Once a day after unlock: look for a newer build quietly; offer it with one tap.
  useEffect(() => {
    if (status !== "open" || __DEV__) return;
    cleanUpdates();
    useUpdate.getState().check().then((rel) => {
      if (rel) toast(`Kozu ${rel.version} is ready`, { action: { label: "Update", run: () => router.push({ pathname: "/settings", params: { section: "updates" } }) } });
    }).catch(() => {});
  }, [status]);
  const recovery = useVault((s) => s.recoveryToShow);
  const settings = useSettings();
  useAutoTidy(status === "open", settings);
  // The welcome steps are for a new vault; one that already holds entries (an update, a joined phone) skips them.
  const fresh = useVault((s) => Object.keys(s.data.txn || {}).length === 0);
  useEffect(() => { if (status === "open" && !settings.onboarded && !fresh && !recovery) saveSettings({ onboarded: true }); }, [status, fresh, recovery]);
  const welcome = status === "open" && !recovery && !settings.onboarded && fresh;
  const shots = useScreenGuard((s) => s.allowed);
  useEffect(() => { setHapticsOn(settings.haptics !== false); }, [settings.haptics]);
  useEffect(() => { if (status === "open") setSmsAlerts(!!settings.smsOn && !!settings.smsAlerts); }, [status, settings.smsOn, settings.smsAlerts]);

  useEffect(() => {
    useVault.getState().init();
    void loadScreenGuard();
  }, []);
  useEffect(() => {
    if (status !== "loading") SplashScreen.hideAsync().catch(() => {});
  }, [status]);
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(t.bg).catch(() => {});
  }, [t.bg]);
  useEffect(() => {
    // Cards and IDs must not show up in screenshots or the recent-apps preview, unless the owner allows it in
    // Settings › Security. Debug builds allow screenshots so the screens can be checked on the emulator.
    blockScreen(!__DEV__ && !(status === "open" && shots));
  }, [status, shots]);

  const root = useRef<any>(null);
  const target = useMemo(() => ({ ref: root, id: "root" }), []);
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.bg }} onTouchStart={(e) => noteTouch(e.nativeEvent.pageX, e.nativeEvent.pageY, true)}
      onTouchMove={(e) => noteMove(e.nativeEvent.pageX, e.nativeEvent.pageY)} onTouchEnd={() => noteLift(true)} onTouchCancel={() => noteLift(false)}>
      <SafeAreaProvider>
        <KeyboardProvider>
          <StatusBar style={t.dark ? "light" : "dark"} />
          <BlurTargetView ref={root} style={{ flex: 1 }}>
          {status === "open" ? (
            <View style={{ flex: 1 }} importantForAccessibility={welcome ? "no-hide-descendants" : "auto"} accessibilityElementsHidden={welcome}><Bounce style={{ flex: 1 }}><Open /></Bounce></View>
          ) : (
            <Lock />
          )}
          {status === "open" && recovery ? <RecoverySheet code={recovery} /> : null}
          {welcome ? <Onboarding /> : null}
          </BlurTargetView>
          {/* Glass popups blur everything drawn above this line. */}
          <GlassTarget.Provider value={target}>
            <OverlayHost />
            <MenuHost />
            <ToastHost />
          </GlassTarget.Provider>
          <Intro ready={status !== "loading"} />
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Open() {
  const t = useTheme();
  const sheet = { backgroundColor: t.bg };
  const settings = useSettings();
  useAutoLock(settings.autoLockMin ?? DEFAULT_LOCK_MIN);
  useEffect(() => startAutoSync(), []);
  useEffect(() => { warnRiskyPhone(); }, []);
  // A button on the home-screen widget: waits here until Kozu is unlocked, then opens its screen.
  useEffect(() => {
    const go = () => setTimeout(() => {
      if (useVault.getState().status !== "open") return; // it just locked; the next unlock runs this again
      const a = takeWidgetAction();
      if (a === "note") router.push({ pathname: "/note/[id]", params: { id: "new" } });
      else if (a === "voice" || a === "write" || a === "scan") router.push({ pathname: "/capture", params: { [a]: "1" } });
      else if (a === "ask" || a === "askvoice") router.push({ pathname: "/ask", params: a === "askvoice" ? { voice: "1" } : {} });
      else if (a === "invest") router.push("/invest");
      else if (a === "diary") router.push({ pathname: "/diary/[date]", params: { date: today() } });
      else if (a) { router.dismissTo("/"); useTabs.getState().go(a); }
    }, 60);
    go();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") go(); });
    return () => sub.remove();
  }, []);
  // A statement PDF shared from the mail app: waits until Kozu is unlocked, then opens with the card bills.
  useEffect(() => {
    const go = () => setTimeout(async () => {
      if (useVault.getState().status !== "open") return;
      const got = await takeShared();
      if (got === "pdf") { if (inIndia()) router.push("/bills"); else doneShared(); }
      else if (got) toast("Kozu reads card statements as PDF files.", { error: true });
    }, 120);
    go();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") go(); });
    return () => sub.remove();
  }, []);
  // Bank mail, when an account is connected: well after the first screen stands, and at most twice an hour.
  useEffect(() => {
    let id: ReturnType<typeof setTimeout>;
    const later = () => { clearTimeout(id); id = setTimeout(() => { checkMailQuietly(); }, 6000); };
    later();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") later(); else clearTimeout(id); });
    return () => { clearTimeout(id); sub.remove(); };
  }, []);
  const cards = useCards();
  const ipos = useIpos();
  const notes = useNotes();
  const holdings = useHoldings();
  const { accounts, bal } = useBalances();
  const bills = useBills();
  const owed = useMemo(() => dues(accounts, bal, today()), [accounts, bal]);
  useEffect(() => {
    // Once the changes settle: a burst of saves plans the reminders one time, not once each.
    const id = setTimeout(() => planReminders(settings, cards, ipos, notes, owed, holdings, bills).catch(() => {}), 1200);
    return () => clearTimeout(id);
  }, [settings, cards, ipos, notes, owed, holdings, bills]);
  useEffect(() => {
    // Tapping a reminder opens the right screen.
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      // Only routes Kozu's own reminders use (lib/deeplink): a notification cannot open any other screen.
      const url = safeNotificationRoute(r.notification.request.content.data?.url);
      if (url && url !== "/") router.push(url as any);
    });
    return () => sub.remove();
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: t.bg },
          animation: "default",
          freezeOnBlur: true, // screens under the open one stop drawing and computing
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="capture" options={{ presentation: "formSheet", sheetAllowedDetents: "fitToContents", sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="review" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="entry" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="count" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="page-edit" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="card-new" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="card-edit" options={{ presentation: "modal" }} />
        <Stack.Screen name="note-share" options={{ presentation: "formSheet", sheetAllowedDetents: [0.9], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="shares" options={{ presentation: "formSheet", sheetAllowedDetents: [0.7, 0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="note-versions" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="note-new" options={{ presentation: "formSheet", sheetAllowedDetents: "fitToContents", sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="holding" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="ipo-edit" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="ipo-step" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="ipo-app" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="holding-trade" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="demat" options={{ presentation: "formSheet", sheetAllowedDetents: [0.95], sheetGrabberVisible: true, sheetCornerRadius: 28, contentStyle: sheet }} />
        <Stack.Screen name="passwords" />
        <Stack.Screen name="widgets" />
        <Stack.Screen name="bin" />
        <Stack.Screen name="reports" />
        <Stack.Screen name="audit" />
        <Stack.Screen name="search" options={{ animation: "fade" }} />
        <Stack.Screen name="photos" />
        <Stack.Screen name="qr" options={{ presentation: "fullScreenModal", animation: "fade" }} />
        <Stack.Screen name="card-scan" options={{ presentation: "fullScreenModal", animation: "fade" }} />
      </Stack>
    </View>
  );
}

// Lock after the app has been in the background for a while (and immediately on "0").
function useAutoLock(minutes: number) {
  const left = useRef<number | null>(null);
  useEffect(() => {
    if (__DEV__ && process.env.EXPO_PUBLIC_DEV_PASSWORD) return; // emulator testing: stay open
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "background") {
        if (awayAllowed()) return; // a picker or share sheet Kozu opened
        // "At once": wipe the key now, so nothing readable stays in memory while the app is away.
        if (minutes === 0) useVault.getState().lock();
        else left.current = Date.now();
      }
      if (s === "active" && left.current) {
        if (Date.now() - left.current >= minutes * 60_000) useVault.getState().lock();
        left.current = null;
      }
    });
    return () => sub.remove();
  }, [minutes]);
}
