// Draws an AI reply from lib/md: headings, lists and task lists, code blocks and tables (each with its own Copy
// button, like other AI chat apps), quotes, links and bold/italic/strikethrough/code inline.
import * as Clipboard from "expo-clipboard";
import { memo, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { parseMd, tableText, type Inline } from "../lib/md";
import { away } from "../lib/vault";
import { Icon } from "./Icon";
import { haptic } from "./kit";
import { font, radius, useTheme } from "./theme";
import { toast } from "./toast";

/** A small "Copy" that turns into "Copied" with a tick for a moment. */
export function CopyChip({ text, label = "Copy", testID }: { text: string; label?: string; testID?: string }) {
  const t = useTheme();
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  return (
    <Pressable testID={testID} accessibilityLabel={label} hitSlop={10}
      onPress={async () => {
        await Clipboard.setStringAsync(text);
        haptic.light();
        setDone(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setDone(false), 1500);
      }}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, height: 28, borderRadius: 14, opacity: pressed ? 0.6 : 1 })}>
      <Icon name={done ? "check" : "copy"} size={14} color={done ? t.green : t.label2} />
      <Text style={{ fontFamily: font.medium, fontSize: 13, color: done ? t.green : t.label2 }}>{done ? "Copied" : label}</Text>
    </Pressable>
  );
}

// Memoized: an old reply is not parsed and laid out again when the chat re-renders.
export const Markdown = memo(function Markdown({ text, color }: { text: string; color?: string }) {
  const t = useTheme();
  const ink = color || t.label;
  const open = (href: string) => away(() => Linking.openURL(href)).catch(() => toast("Could not open the link", { error: true }));
  const run = (parts: Inline[], size = 16.5, weight = font.regular) =>
    parts.map((p, i) => (
      <Text key={i} onPress={p.href ? () => open(p.href!) : undefined} suppressHighlighting={false}
        style={{
          fontFamily: p.code ? "monospace" : p.b ? font.semibold : weight, fontStyle: p.i ? "italic" : "normal",
          fontSize: p.code ? size - 2 : size, color: p.href ? t.accent : ink, backgroundColor: p.code ? t.fill : undefined,
          textDecorationLine: p.href ? "underline" : p.s ? "line-through" : "none",
        }}>{p.code ? ` ${p.text} ` : p.text}</Text>
    ));
  const box = { borderRadius: radius.m, borderWidth: 0.5, borderColor: t.sep, overflow: "hidden" as const };
  const bar = { flexDirection: "row" as const, alignItems: "center" as const, justifyContent: "space-between" as const, paddingLeft: 12, paddingRight: 4, height: 34, backgroundColor: t.fill2 };
  return (
    <View style={{ gap: 8 }}>
      {parseMd(text).map((b, i) => {
        if (b.k === "h") return <Text key={i} selectable style={{ lineHeight: 26, marginTop: i ? 6 : 0 }}>{run(b.parts, b.level <= 2 ? 19 : 17, font.bold)}</Text>;
        if (b.k === "p") return <Text key={i} selectable style={{ lineHeight: 24 }}>{run(b.parts)}</Text>;
        if (b.k === "li")
          return (
            <View key={i} style={{ flexDirection: "row", gap: 8, paddingLeft: b.depth * 16 }}>
              {b.done !== undefined ? (
                <View style={{ paddingTop: 3 }}><Icon name={b.done ? "checkCircle" : "circle"} size={18} color={b.done ? t.green : t.label3} /></View>
              ) : (
                <Text style={{ fontFamily: font.semibold, fontSize: 16.5, color: t.label2, minWidth: b.ordered ? 20 : 10, lineHeight: 24 }}>{b.ordered ? `${b.n}.` : "•"}</Text>
              )}
              <Text selectable style={{ flex: 1, lineHeight: 24, opacity: b.done ? 0.6 : 1 }}>{run(b.parts)}</Text>
            </View>
          );
        if (b.k === "code")
          return (
            <View key={i} style={[box, { backgroundColor: t.fill }]}>
              <View style={bar}>
                <Text style={{ fontFamily: font.medium, fontSize: 12.5, color: t.label2 }}>{b.lang || "text"}</Text>
                <CopyChip text={b.text} testID={`copy-code-${i}`} />
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 12 }}>
                <Text selectable style={{ fontFamily: "monospace", fontSize: 14, color: ink, lineHeight: 20 }}>{b.text}</Text>
              </ScrollView>
            </View>
          );
        if (b.k === "table")
          return (
            <View key={i} style={box}>
              <View style={bar}>
                <Text style={{ fontFamily: font.medium, fontSize: 12.5, color: t.label2 }}>Table · {b.rows.length} {b.rows.length === 1 ? "row" : "rows"}</Text>
                <CopyChip text={tableText(b.raw)} testID={`copy-table-${i}`} />
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View>
                  {[b.head, ...b.rows].map((row, r) => (
                    <View key={r} style={{ flexDirection: "row", borderTopWidth: r ? 0.5 : 0, borderColor: t.sep, backgroundColor: r === 0 ? t.fill : r % 2 ? "transparent" : t.fill + "55" }}>
                      {row.map((cell, c) => (
                        <View key={c} style={{ minWidth: 96, maxWidth: 220, paddingHorizontal: 12, paddingVertical: 9, borderLeftWidth: c ? 0.5 : 0, borderColor: t.sep }}>
                          <Text selectable style={{ lineHeight: 20 }}>{run(cell, 14.5, r === 0 ? font.semibold : font.regular)}</Text>
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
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
});
