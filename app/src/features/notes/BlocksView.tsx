// Notes and diary lines as plain native text: the diary's day page, version history and AI drafts. Read only.
import { Image } from "expo-image";
import { memo, useEffect, useMemo, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { parseTable } from "../../lib/noteai";
import { markRuns, numbering, type Block, type MarkCode } from "../../lib/notes";
import { loadPhoto } from "../../lib/vault";
import { Icon } from "../../ui/Icon";
import { T } from "../../ui/kit";
import { font, radius, useTheme } from "../../ui/theme";

function Rich({ b, size, color, bold }: { b: Block; size: number; color: string; bold?: boolean }) {
  const t = useTheme();
  const has = (m: readonly MarkCode[], c: MarkCode) => m.includes(c);
  return (
    <Text style={{ flex: 1, fontSize: size, lineHeight: size * 1.5, color, fontFamily: bold ? font.semibold : font.regular, textDecorationLine: b.k === "c" && b.done ? "line-through" : "none" }}>
      {markRuns(b).map((r, i) => (
        <Text key={i} style={{
          fontFamily: has(r.marks, "b") ? font.bold : undefined, fontStyle: has(r.marks, "i") ? "italic" : undefined,
          textDecorationLine: has(r.marks, "u") && has(r.marks, "s") ? "underline line-through" : has(r.marks, "u") ? "underline" : has(r.marks, "s") ? "line-through" : undefined,
          backgroundColor: has(r.marks, "h") ? (t.dark ? "rgba(255,214,77,0.30)" : "#FFE58A") : undefined,
        }}>{r.s}</Text>
      ))}
    </Text>
  );
}

function Pic({ id, w }: { id: string; w?: number }) {
  const t = useTheme();
  const [uri, setUri] = useState<string | null>(null);
  const [ratio, setRatio] = useState(4 / 3);
  useEffect(() => { let on = true; loadPhoto(id).then((u) => { if (on) setUri(u); }).catch(() => {}); return () => { on = false; }; }, [id]);
  return <Image source={uri ? { uri } : undefined} onLoad={(e) => { if (e.source.height) setRatio(e.source.width / e.source.height); }} contentFit="cover"
    style={{ width: `${Math.max(25, Math.min(100, w || 100))}%`, aspectRatio: ratio, borderRadius: radius.m, backgroundColor: t.fill, marginVertical: 6 }} />;
}

export const BlocksView = memo(function BlocksView({ blocks, max }: { blocks: Block[]; max?: number }) {
  const t = useTheme();
  const nums = useMemo(() => numbering(blocks), [blocks]);
  const list = max ? blocks.slice(0, max) : blocks;
  return (
    <View style={{ gap: 2 }}>
      {list.map((b, i) => {
        const pad = { paddingLeft: Math.min(4, b.ind || 0) * 20 };
        const row = (mark: React.ReactNode) => <View key={i} style={[{ flexDirection: "row", gap: 8, paddingVertical: 2 }, pad]}><View style={{ width: 20, minHeight: 24, alignItems: "center", justifyContent: "center", alignSelf: "flex-start" }}>{mark}</View><Rich b={b} size={16} color={b.done ? t.label2 : t.label} /></View>;
        if (b.au) return <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 }}><Icon name="wave" size={18} color={t.accent} /><T v="callout">{b.text || "Voice note"}</T></View>;
        switch (b.k) {
          case "p": return <Pic key={i} id={b.text} w={b.w} />;
          case "hr": return <View key={i} style={{ height: 1, backgroundColor: t.sep, marginVertical: 10 }} />;
          case "c": return row(<Icon name={b.done ? "checkCircle" : "circle"} size={18} color={b.done ? t.green : t.label3} />);
          case "b": return row(<T v="callout" c="label2">•</T>);
          case "n": return row(<T v="footnote" c="label2" num>{nums[i]}.</T>);
          case "tg": return row(<Icon name="down" size={14} color={t.label2} />);
          case "h": return <Rich key={i} b={b} size={b.lv === 3 ? 17 : b.lv === 2 ? 19 : 22} color={t.label} bold />;
          case "q": return <View key={i} style={[{ borderLeftWidth: 3, borderColor: t.accent, paddingLeft: 10, marginVertical: 4 }]}><Rich b={b} size={16} color={t.label2} /></View>;
          case "co": case "cd": return <View key={i} style={{ backgroundColor: t.fill, borderRadius: radius.m, padding: 10, marginVertical: 4 }}><Rich b={b} size={b.k === "cd" ? 14 : 16} color={t.label} /></View>;
          case "tb": return (
            <ScrollView key={i} horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
              <View style={{ borderWidth: 1, borderColor: t.sep, borderRadius: radius.m, overflow: "hidden" }}>
                {parseTable(b.text).map((r, y) => <View key={y} style={{ flexDirection: "row", backgroundColor: y ? undefined : t.fill, borderTopWidth: y ? 1 : 0, borderColor: t.sep }}>
                  {r.map((c, x) => <T key={x} v="footnote" style={{ width: 120, padding: 8, fontFamily: y ? undefined : font.semibold }}>{c}</T>)}
                </View>)}
              </View>
            </ScrollView>
          );
          default: return <View key={i} style={[{ minHeight: 24, flexDirection: "row" }, pad]}><Rich b={b} size={16} color={t.label} /></View>;
        }
      })}
    </View>
  );
});
