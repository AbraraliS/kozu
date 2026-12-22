// "Remind me": three quick times, or a day and an hour. The notification carries the title only (never for a locked note).
import { useState } from "react";
import { View } from "react-native";
import { addDays, today } from "../../lib/money";
import { Button, Chip, T } from "../../ui/kit";
import { DateField, shortDay } from "../../ui/DateField";
import { notifyAllowed } from "../../lib/notify";
import { toast } from "../../ui/toast";

const HOURS = [8, 10, 13, 17, 20, 22];
const hourText = (h: number) => `${h % 12 || 12} ${h < 12 ? "am" : "pm"}`;
const at = (day: string, h: number) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d, h).getTime(); };
const keyOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const reminderText = (ms: number) => `Reminder ${shortDay(keyOf(ms))}, ${new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`;

export function NoteReminder({ value, onChange }: { value?: number; onChange: (at: number | undefined) => void }) {
  const [day, setDay] = useState(value && value > Date.now() ? keyOf(value) : addDays(today(), 1));
  const [hour, setHour] = useState(value && value > Date.now() ? new Date(value).getHours() : 10);
  const set = async (ms: number) => {
    if (ms <= Date.now()) return toast("Pick a time that is still to come.", { error: true });
    if (!(await notifyAllowed(true))) return toast("Allow notifications for Kozu first.", { error: true });
    onChange(ms);
    toast(reminderText(ms));
  };
  return (
    <View testID="note-reminder" style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Chip testID="remind-hour" label="In 1 hour" onPress={() => void set(Date.now() + 3600_000)} />
        {new Date().getHours() < 20 ? <Chip label="Tonight" onPress={() => void set(at(today(), 20))} /> : null}
        <Chip label="Tomorrow morning" onPress={() => void set(at(addDays(today(), 1), 9))} />
      </View>
      <DateField label="Day" value={day} onChange={setDay} clearable={false} style={{ marginBottom: 0 }} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{HOURS.map((h) => <Chip key={h} label={hourText(h)} active={hour === h} onPress={() => setHour(h)} />)}</View>
      <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
        <Button small testID="remind-set" title="Set reminder" icon="bell" onPress={() => void set(at(day, hour))} />
        {value ? <Button small kind="plain" title="Remove" onPress={() => onChange(undefined)} /> : null}
        {value && value <= Date.now() ? <T v="caption" c="label2">The last one has passed.</T> : null}
      </View>
    </View>
  );
}
