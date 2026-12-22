// Khata › Ledger: the trial balance, reports and the change log.
import { router } from "expo-router";
import { useWindowDimensions, View } from "react-native";
import { formatMoney } from "../../lib/currency";
import { kindOf, type Account } from "../../lib/money";
import { Icon, KIND_ICON } from "../../ui/Icon";
import { Press, T, usePrivacy } from "../../ui/kit";
import { font, space, useTheme } from "../../ui/theme";

/** Every page with its closing balance in Dr or Cr, like the trial balance in a bahi; totals at the foot.
 *  Tap a page to open its ledger. */
export function TrialBalance({ pages, bal }: { pages: Account[]; bal: Record<string, number> }) {
  const t = useTheme();
  const hide = usePrivacy((s) => s.hide);
  const rows = pages.filter((a) => bal[a.id]).sort((a, b) => Math.abs(bal[b.id]) - Math.abs(bal[a.id]));
  const dr = rows.reduce((s, a) => s + Math.max(0, bal[a.id]), 0);
  const cr = rows.reduce((s, a) => s + Math.max(0, -bal[a.id]), 0);
  const { width } = useWindowDimensions();
  const cw = width < 380 ? 76 : 92;
  const n = (v: number) => (hide ? "••" : v ? formatMoney(v, undefined, { bare: true }) : "");
  const cell = { fontSize: width < 380 ? 13 : 14, fontVariant: ["tabular-nums" as const] };
  return (
    <View style={{ marginTop: space.m }}>
      <View style={{ flexDirection: "row", gap: 10, marginBottom: space.m }}>
        <Press testID="open-reports" onPress={() => router.push("/reports")} scaleTo={0.97} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, height: 48, paddingHorizontal: 14, borderRadius: 16, backgroundColor: t.surface }}>
          <Icon name="chart" size={18} color={t.accent} />
          <T v="callout" style={{ flex: 1 }}>Reports</T>
        </Press>
        <Press testID="open-audit" onPress={() => router.push("/audit")} scaleTo={0.97} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, height: 48, paddingHorizontal: 14, borderRadius: 16, backgroundColor: t.surface }}>
          <Icon name="clock" size={18} color={t.accent} />
          <T v="callout" style={{ flex: 1 }}>Changes</T>
        </Press>
      </View>
      <View testID="trial" style={{ borderRadius: 20, backgroundColor: t.surface, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", paddingHorizontal: space.l, paddingVertical: 10, backgroundColor: t.accentSoft }}>
          <T style={{ flex: 1, fontFamily: font.semibold, fontSize: 12, color: t.label2 }}>Page</T>
          <T style={{ width: cw, textAlign: "right", fontFamily: font.semibold, fontSize: 12, color: t.label2 }}>Dr</T>
          <T style={{ width: cw, textAlign: "right", fontFamily: font.semibold, fontSize: 12, color: t.label2 }}>Cr</T>
        </View>
        {rows.map((a) => (
          <Press key={a.id} testID={`tb-${a.name}`} scaleTo={0.99} onPress={() => router.push({ pathname: "/page/[id]", params: { id: a.id, view: "ledger" } })}
            style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: space.l, paddingVertical: 12, borderBottomWidth: 0.5, borderColor: t.sep }}>
            <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Icon name={KIND_ICON[a.kind]} size={18} color={a.color || kindOf(a.kind).tint} weight="duotone" />
              <T v="callout" lines={1} style={{ flex: 1 }}>{a.name}</T>
            </View>
            <T style={{ ...cell, width: cw, textAlign: "right", color: t.green, fontFamily: font.medium }}>{n(Math.max(0, bal[a.id]))}</T>
            <T style={{ ...cell, width: cw, textAlign: "right", color: t.red, fontFamily: font.medium }}>{n(Math.max(0, -bal[a.id]))}</T>
          </Press>
        ))}
        <View style={{ flexDirection: "row", paddingHorizontal: space.l, paddingVertical: 12 }}>
          <T style={{ flex: 1, fontFamily: font.bold }}>Total</T>
          <T style={{ ...cell, width: cw, textAlign: "right", fontFamily: font.bold }}>{n(dr)}</T>
          <T style={{ ...cell, width: cw, textAlign: "right", fontFamily: font.bold }}>{n(cr)}</T>
        </View>
      </View>
      <T v="footnote" c="label3" style={{ marginTop: 8, marginHorizontal: 4 }}>Dr: money held or owed to you. Cr: money you owe. Open a page for its full ledger and PDF.</T>
    </View>
  );
}
