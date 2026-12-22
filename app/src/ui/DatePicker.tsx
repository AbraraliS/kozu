// One calendar for jumping far back without tapping arrows: a month of days (Today's date title), or a year of
// months (Khata's Month view, and the day picker's own month title). Pure JS, so no native picker to match the
// theme; a centred card that fades in, Back closes it. Future dates are shown but can't be picked, unless `future` is set.
import { useEffect, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import Animated, { FadeIn, FadeOut, ZoomIn } from "react-native-reanimated";
import { useBackClose } from "../lib/back";
import { today } from "../lib/money";
import { Icon } from "./Icon";
import { Button, IconButton, Press, T, haptic } from "./kit";
import { font, radius, space, useTheme } from "./theme";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEK = ["S", "M", "T", "W", "T", "F", "S"];
const pad = (n: number) => String(n).padStart(2, "0");

type Props = {
  visible: boolean;
  onClose: () => void;
  /** "day": value is YYYY-MM-DD. "month": value is YYYY-MM. */
  mode: "day" | "month";
  value: string;
  onPick: (v: string) => void;
  /** Days (YYYY-MM-DD) that get a small dot: days with spending. */
  marks?: Map<string, number>;
  /** Days after today can be picked too (maturity, listing day). */
  future?: boolean;
};

export function DatePicker({ visible, onClose, mode, value, onPick, marks, future: ahead }: Props) {
  const t = useTheme();
  const now = today();
  const [ny, nm] = now.split("-").map(Number);
  const [vy, vm] = value.split("-").map(Number);
  // What the card shows: a month of days, or a year of months.
  const [view, setView] = useState<"days" | "months">(mode === "month" ? "months" : "days");
  const [y, setY] = useState(vy);
  const [m, setM] = useState(vm);
  useEffect(() => {
    if (!visible) return;
    setView(mode === "month" ? "months" : "days");
    setY(vy);
    setM(vm);
  }, [visible]);
  useBackClose(visible, () => (mode === "day" && view === "months" ? setView("days") : onClose()));

  const shiftMonth = (n: number) => {
    const d = new Date(y, m - 1 + n, 1);
    if (!ahead && d.getFullYear() * 12 + d.getMonth() > ny * 12 + nm - 1) return;
    haptic.tap();
    setY(d.getFullYear());
    setM(d.getMonth() + 1);
  };
  const shiftYear = (n: number) => {
    if (!ahead && y + n > ny) return;
    haptic.tap();
    setY(y + n);
  };
  const pickMonth = (mo: number) => {
    haptic.tap();
    if (mode === "month") { onPick(`${y}-${pad(mo)}`); return onClose(); }
    setM(mo);
    setView("days");
  };

  const first = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const canNext = ahead || (view === "days" ? y * 12 + m < ny * 12 + nm : y < ny);

  return (
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      {visible ? (
        <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(140)} style={{ flex: 1 }}>
          <Pressable onPress={onClose} accessibilityLabel="Close" style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)", alignItems: "center", justifyContent: "center", padding: space.l }}>
            <Animated.View entering={ZoomIn.duration(200).withInitialValues({ transform: [{ scale: 0.96 }] })} style={{ width: "100%", maxWidth: 380 }}>
              <Pressable testID="date-picker" onPress={() => {}} style={{ backgroundColor: t.elevated, borderRadius: radius.xl, padding: space.l, gap: space.m }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <IconButton icon="left" label={view === "days" ? "Previous month" : "Previous year"} size={36} onPress={() => (view === "days" ? shiftMonth(-1) : shiftYear(-1))} />
                  <Press testID="picker-title" onPress={() => { haptic.tap(); setView(view === "days" ? "months" : mode === "day" ? "days" : "months"); }} scaleTo={0.96}
                    accessibilityLabel={view === "days" ? `${MONTHS[m - 1]} ${y}, choose a month` : `${y}`}
                    style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, minHeight: 44 }}>
                    <T v="headline">{view === "days" ? `${MONTHS[m - 1]} ${y}` : `${y}`}</T>
                    {view === "days" ? <Icon name="down" size={16} color={t.label3} /> : null}
                  </Press>
                  <IconButton icon="right" label={view === "days" ? "Next month" : "Next year"} size={36} tint={canNext ? t.label : t.label3}
                    onPress={() => (view === "days" ? shiftMonth(1) : shiftYear(1))} />
                </View>

                {view === "days" ? (
                  <View>
                    <View style={{ flexDirection: "row" }}>
                      {WEEK.map((w, i) => <T key={i} v="caption" c="label3" center style={{ flex: 1, fontFamily: font.semibold }}>{w}</T>)}
                    </View>
                    {Array.from({ length: cells.length / 7 }, (_, r) => (
                      <View key={r} style={{ flexDirection: "row", marginTop: 4 }}>
                        {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
                          if (!d) return <View key={i} style={{ flex: 1, height: 44 }} />;
                          const key = `${y}-${pad(m)}-${pad(d)}`;
                          const on = key === value;
                          const isToday = key === now;
                          const future = !ahead && key > now;
                          const dot = !!marks?.get(key);
                          return (
                            <Press key={i} testID={`pick-${key}`} disabled={future} scaleTo={0.9} accessibilityLabel={key}
                              onPress={() => { haptic.tap(); onPick(key); onClose(); }}
                              style={{ flex: 1, height: 44, alignItems: "center", justifyContent: "center" }}>
                              <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: on ? (isToday ? t.accent : t.label) : "transparent" }}>
                                <T style={{ fontSize: 16, fontFamily: on || isToday ? font.bold : font.medium, color: on ? (isToday ? t.accentInk : t.bg) : future ? t.label3 : isToday ? t.accent : t.label }}>{d}</T>
                              </View>
                              {dot && !on ? <View style={{ position: "absolute", bottom: 1, width: 4, height: 4, borderRadius: 2, backgroundColor: t.label3 }} /> : null}
                            </Press>
                          );
                        })}
                      </View>
                    ))}
                  </View>
                ) : (
                  <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
                    {MONTHS.map((name, i) => {
                      const mo = i + 1;
                      const future = !ahead && y * 12 + mo > ny * 12 + nm;
                      const on = y === vy && mo === vm;
                      return (
                        <View key={name} style={{ width: "33.33%", padding: 4 }}>
                          <Press testID={`pick-m-${y}-${pad(mo)}`} disabled={future} onPress={() => pickMonth(mo)} scaleTo={0.95} accessibilityLabel={`${name} ${y}`}
                            style={{ height: 48, borderRadius: radius.m, alignItems: "center", justifyContent: "center", backgroundColor: on ? t.label : t.fill }}>
                            <T v="callout" style={{ fontFamily: on ? font.bold : font.medium, color: on ? t.bg : future ? t.label3 : t.label }}>{name.slice(0, 3)}</T>
                          </Press>
                        </View>
                      );
                    })}
                  </View>
                )}

                <Button testID="pick-now" title={mode === "day" ? "Today" : "This month"} kind="secondary" small onPress={() => {
                  haptic.tap();
                  onPick(mode === "day" ? now : now.slice(0, 7));
                  onClose();
                }} />
              </Pressable>
            </Animated.View>
          </Pressable>
        </Animated.View>
      ) : null}
    </Modal>
  );
}
