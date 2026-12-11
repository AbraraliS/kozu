// Keep common choices visible and expand the remaining pages in place.
import { useState } from "react";
import { TextInput, View } from "react-native";
import type { Account } from "../lib/money";
import { Chip, T } from "../ui/kit";
import { KIND_ICON } from "../ui/Icon";
import { font, radius, space, useTheme } from "../ui/theme";

export function AccountPicker({ label, value, accounts, onChange, allowNew = true, testID }: { label: string; value?: string; accounts: Account[]; onChange: (id: string) => void; allowNew?: boolean; testID?: string }) {
  const t = useTheme();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const live = accounts.filter((a) => !a.archived);
  const [expanded, setExpanded] = useState(false);
  const [q, setQ] = useState("");
  // Most used first (the caller ranks them); the rest open in place with a search when there are many.
  const shown = expanded ? live.filter((a) => !q.trim() || `${a.name} ${a.aliases || ""}`.toLowerCase().includes(q.trim().toLowerCase())) : live.filter((a, i) => i < 4 || a.id === value);
  const isNew = value?.startsWith("new:");
  return (
    <View testID={testID} style={{ marginTop: space.m }}>
      <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 2 }}>{label}</T>
      {expanded && live.length > 8 ? (
        <TextInput value={q} onChangeText={setQ} placeholder="Find a page" placeholderTextColor={t.label3} autoFocus
          style={{ height: 40, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 12, color: t.label, fontFamily: font.regular, fontSize: 15, marginBottom: 8 }} />
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {isNew ? <Chip label={`${value!.slice(4)} (new)`} active icon="person" /> : null}
        {shown.map((a) => <Chip key={a.id} label={a.name} icon={KIND_ICON[a.kind]} active={value === a.id} onPress={() => { onChange(a.id); if (expanded) { setExpanded(false); setQ(""); } }} />)}
        {(expanded || shown.length < live.length) ? <Chip label={expanded ? "Fewer" : `More (${live.length - shown.length})`} icon={expanded ? "close" : "more"} onPress={() => { setExpanded(!expanded); setQ(""); }} /> : null}
        {allowNew ? <Chip label="New person" icon="add" onPress={() => setAdding(true)} /> : null}
      </View>
      {adding ? (
        <TextInput
          autoFocus
          value={name}
          onChangeText={setName}
          placeholder="Name"
          placeholderTextColor={t.label3}
          onSubmitEditing={() => { if (name.trim()) onChange(`new:${name.trim()}`); setAdding(false); setName(""); }}
          onBlur={() => setAdding(false)}
          style={{ marginTop: 8, height: 44, borderRadius: radius.m, backgroundColor: t.fill, paddingHorizontal: 14, color: t.label, fontFamily: font.regular, fontSize: 16 }}
        />
      ) : null}
    </View>
  );
}
