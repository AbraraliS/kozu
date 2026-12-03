// Horizontal chips to pick a page (place or person), with "+ New person".
import { useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import type { Account } from "../lib/money";
import { Chip, T } from "../ui/kit";
import { KIND_ICON } from "../ui/Icon";
import { font, radius, space, useTheme } from "../ui/theme";

export function AccountPicker({ label, value, accounts, onChange, allowNew = true, testID }: { label: string; value?: string; accounts: Account[]; onChange: (id: string) => void; allowNew?: boolean; testID?: string }) {
  const t = useTheme();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const live = accounts.filter((a) => !a.archived);
  const isNew = value?.startsWith("new:");
  return (
    <View testID={testID} style={{ marginTop: space.m }}>
      <T v="caption" c="label2" style={{ marginBottom: 6, marginLeft: 2 }}>{label}</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
        {isNew ? <Chip label={`${value!.slice(4)} (new)`} active icon="person" /> : null}
        {live.map((a) => <Chip key={a.id} label={a.name} icon={KIND_ICON[a.kind]} active={value === a.id} onPress={() => onChange(a.id)} />)}
        {allowNew ? <Chip label="New person" icon="add" onPress={() => setAdding(true)} /> : null}
      </ScrollView>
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
