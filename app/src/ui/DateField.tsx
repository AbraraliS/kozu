// A date you pick instead of type: shows "4 Dec 2026", opens the calendar. Future days are fine here.
import { useState } from "react";
import { View } from "react-native";
import { today } from "../lib/money";
import { DatePicker } from "./DatePicker";
import { Icon } from "./Icon";
import { Press, T, haptic } from "./kit";
import { space, useTheme } from "./theme";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "4 Dec", with the year when it is not this one. */
export function shortDay(key?: string) {
  if (!key) return "";
  const [y, m, d] = key.split("-").map(Number);
  return `${d} ${MON[m - 1]}${y !== new Date().getFullYear() ? ` ${y}` : ""}`;
}

export function DateField({ label, value, onChange, testID, clearable = true, style }: { label: string; value?: string; onChange: (v: string) => void; testID?: string; clearable?: boolean; style?: any }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const ok = !!value && /^\d{4}-\d{2}-\d{2}$/.test(value);
  return (
    <View style={[{ marginBottom: space.m }, style]}>
      <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 4 }}>{label}</T>
      <View style={{ height: 52, borderRadius: 26, borderWidth: 1.5, borderColor: t.glassLine, backgroundColor: t.glassFill, flexDirection: "row", alignItems: "center" }}>
        <Press testID={testID} onPress={() => { haptic.tap(); setOpen(true); }} scaleTo={0.98} accessibilityRole="button" accessibilityLabel={`${label}: ${ok ? shortDay(value) : "not set"}`}
          style={{ flex: 1, height: 49, paddingLeft: 16, justifyContent: "center" }}>
          <T v="body" lines={1} c={ok ? "label" : "label3"}>{ok ? shortDay(value) : "Pick a day"}</T>
        </Press>
        {ok && clearable ? (
          <Press onPress={() => { haptic.tap(); onChange(""); }} accessibilityRole="button" accessibilityLabel={`Clear ${label}`} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
            <Icon name="close" size={16} color={t.label3} />
          </Press>
        ) : null}
      </View>
      <DatePicker visible={open} onClose={() => setOpen(false)} mode="day" value={ok ? value! : today()} onPick={onChange} future />
    </View>
  );
}
