// Draws an AI reply from lib/md: headings, lists, code blocks, quotes, bold/italic/code inline.
import { Text, View } from "react-native";
import { parseMd, type Inline } from "../lib/md";
import { font, radius, useTheme } from "./theme";

export function Markdown({ text, color }: { text: string; color?: string }) {
  const t = useTheme();
  const ink = color || t.label;
  const run = (parts: Inline[], size = 16.5, weight = font.regular) =>
    parts.map((p, i) => (
      <Text key={i} style={{
        fontFamily: p.code ? "monospace" : p.b ? font.semibold : weight, fontStyle: p.i ? "italic" : "normal",
        fontSize: p.code ? size - 2 : size, color: ink, backgroundColor: p.code ? t.fill : undefined,
      }}>{p.text}</Text>
    ));
  return (
    <View style={{ gap: 8 }}>
      {parseMd(text).map((b, i) => {
        if (b.k === "h") return <Text key={i} selectable style={{ lineHeight: 26, marginTop: i ? 6 : 0 }}>{run(b.parts, b.level <= 2 ? 19 : 17, font.bold)}</Text>;
        if (b.k === "p") return <Text key={i} selectable style={{ lineHeight: 24 }}>{run(b.parts)}</Text>;
        if (b.k === "li")
          return (
            <View key={i} style={{ flexDirection: "row", gap: 8, paddingLeft: b.depth * 16 }}>
              <Text style={{ fontFamily: font.semibold, fontSize: 16.5, color: t.label2, minWidth: b.ordered ? 20 : 10, lineHeight: 24 }}>{b.ordered ? `${b.n}.` : "•"}</Text>
              <Text selectable style={{ flex: 1, lineHeight: 24 }}>{run(b.parts)}</Text>
            </View>
          );
        if (b.k === "code")
          return (
            <View key={i} style={{ borderRadius: radius.m, backgroundColor: t.fill, padding: 12 }}>
              <Text selectable style={{ fontFamily: "monospace", fontSize: 14, color: ink, lineHeight: 20 }}>{b.text}</Text>
            </View>
          );
        if (b.k === "quote")
          return (
            <View key={i} style={{ borderLeftWidth: 3, borderColor: t.accent, paddingLeft: 10 }}>
              <Text selectable style={{ lineHeight: 24 }}>{run(b.parts)}</Text>
            </View>
          );
        return <View key={i} style={{ height: 0.5, backgroundColor: t.sep, marginVertical: 4 }} />;
      })}
    </View>
  );
}
