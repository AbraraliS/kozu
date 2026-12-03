// One quiet toast at a time, above the tab bar. Optional action (Undo).
import { Pressable, View } from "react-native";
import Animated, { FadeInDown, FadeOutDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { create } from "zustand";
import { Icon } from "./Icon";
import { T } from "./kit";
import { useTheme } from "./theme";

type Toast = { id: number; text: string; action?: { label: string; run: () => void }; error?: boolean };
const useToast = create<{ t: Toast | null }>(() => ({ t: null }));
let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(text: string, opts: { action?: Toast["action"]; error?: boolean; ms?: number } = {}) {
  clearTimeout(timer);
  useToast.setState({ t: { id: Date.now(), text, action: opts.action, error: opts.error } });
  timer = setTimeout(() => useToast.setState({ t: null }), opts.ms ?? (opts.action ? 4500 : 2200));
}

export function ToastHost() {
  const t = useToast((s) => s.t);
  const th = useTheme();
  const insets = useSafeAreaInsets();
  if (!t) return null;
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: insets.bottom + 96, alignItems: "center" }}>
      <Animated.View key={t.id} entering={FadeInDown.duration(220)} exiting={FadeOutDown.duration(160)}
        style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: th.dark ? "#2C2C2E" : "#1C1C1E", paddingLeft: 16, paddingRight: t.action ? 8 : 18, height: 48, borderRadius: 24, maxWidth: "90%", boxShadow: "0 8px 24px rgba(0,0,0,0.25)" }}>
        <Icon name={t.error ? "warn" : "checkCircle"} size={18} color={t.error ? th.red : "#3DDC84"} />
        <T v="sub" style={{ color: "#fff", flexShrink: 1 }} lines={2}>{t.text}</T>
        {t.action ? (
          <Pressable onPress={() => { t.action!.run(); useToast.setState({ t: null }); }} hitSlop={8} style={{ paddingHorizontal: 12, height: 36, justifyContent: "center", borderRadius: 18, backgroundColor: "rgba(255,255,255,0.12)" }}>
            <T v="label" style={{ color: "#E8C36A" }}>{t.action.label}</T>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}
