// The one search box: a pill with the glass, and a cross once something is typed.
import { useRef, type Ref } from "react";
import { TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { Icon } from "./Icon";
import { Press } from "./kit";
import { font, useTheme } from "./theme";

export function SearchField({ value, onChange, style, ref, ...p }: { value: string; onChange: (q: string) => void; style?: StyleProp<ViewStyle>; ref?: Ref<TextInput> } & Omit<TextInputProps, "value" | "onChange" | "onChangeText" | "style">) {
  const t = useTheme(), own = useRef<TextInput>(null), box = (ref as typeof own) || own;
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 8, height: 48, paddingLeft: 16, borderRadius: 24, borderCurve: "continuous", backgroundColor: t.fill }, style]}>
      <Icon name="search" size={18} color={t.label2} />
      <TextInput {...p} ref={box} value={value} onChangeText={onChange} placeholderTextColor={t.label3} autoCorrect={false} autoCapitalize="none" returnKeyType="search"
        style={{ flex: 1, height: 48, color: t.label, fontFamily: font.regular, fontSize: 16, padding: 0 }} />
      {value ? <Press accessibilityRole="button" accessibilityLabel="Clear" onPress={() => { onChange(""); box.current?.focus(); }} style={{ width: 44, height: 48, alignItems: "center", justifyContent: "center" }}><Icon name="close" size={16} color={t.label2} /></Press> : <View style={{ width: 8 }} />}
    </View>
  );
}
