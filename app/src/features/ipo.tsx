// Shared pieces of the IPO screens: money text that respects the privacy switch, stage labels, small stats.
import * as Sharing from "expo-sharing";
import { Share, View } from "react-native";
import { calc, dueText, ipoCsv, type Ipo, type IpoApp, type Stage } from "../lib/ipo";
import { hiddenMoney } from "../lib/currency";
import { friendlyError } from "../lib/errors";
import { removeIpo } from "../lib/ipoStore";
import { openMenu } from "../ui/menu";
import { away } from "../lib/vault";
import type { IconName } from "../ui/Icon";
import { T, rupees, usePrivacy } from "../ui/kit";
import { toast } from "../ui/toast";
import type { Theme } from "../ui/theme";

/** Money as text: "₹15,000", with + or − when asked, dots when amounts are hidden. */
export function useMoney() {
  const hide = usePrivacy((s) => s.hide);
  return (n: number, sign = false) => (hide ? hiddenMoney() : `${sign && n ? (n > 0 ? "+" : "−") : n < 0 ? "−" : ""}${rupees(Math.abs(n))}`);
}

export const STAGE: Record<Stage, { label: string; icon: IconName; tint: "accent" | "green" | "orange" | "label3" }> = {
  applied: { label: "Waiting", icon: "clock", tint: "accent" },
  holding: { label: "Holding", icon: "invest", tint: "green" },
  collect: { label: "To come back", icon: "refund", tint: "orange" },
  done: { label: "Done", icon: "checkCircle", tint: "label3" },
};
export const tintOf = (t: Theme, s: Stage) => t[STAGE[s].tint];

/** Section titles for a list split by stage. */
export const STAGE_TITLE: Record<Stage, string> = { applied: "Waiting for the result", holding: "Holding shares", collect: "Money to come back", done: "Done" };

/** "2 of 5 allotted", "5 waiting", "None allotted". */
export function resultLine(i: Ipo) {
  const yes = i.apps.filter((a) => a.result === "yes").length;
  const wait = i.apps.filter((a) => !a.result).length;
  if (wait === i.apps.length) return `${wait} waiting`;
  return `${yes ? `${yes} of ${i.apps.length} allotted` : "None allotted"}${wait ? ` · ${wait} waiting` : ""}`;
}

/** The line under a demat's name on an IPO. */
export function appLine(i: Ipo, a: IpoApp, money: (n: number, s?: boolean) => string) {
  const c = calc(i, a);
  if (!a.result) return `${money(c.amount)} ${a.route === "send" ? `sent to ${a.name}` : "blocked in bank"}`;
  if (a.result === "no") return c.due > 0.005 ? `Not allotted · ${money(c.due)} to come back` : "Not allotted";
  const bits = [`${c.shares} shares`];
  if (c.sold) bits.push(c.left ? `${c.sold} sold` : "all sold");
  if (c.due > 0.005) bits.push(`${money(c.due)} to come back`);
  return bits.join(" · ");
}

export function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 92 }}>
      <T v="caption" c="label2" lines={1}>{label}</T>
      <T v="headline" num lines={1} style={color ? { color } : undefined}>{value}</T>
    </View>
  );
}

/** Delete an IPO and its khata entries, with a way back. `then` runs once it is gone. */
export function confirmDelete(ipo: Ipo, then?: () => void) {
  openMenu({ title: `Delete ${ipo.name}?`, sub: "Its khata entries go too.", items: [{ label: "Delete", icon: "trash", danger: true, onPress: async () => {
    try {
      const undo = await removeIpo(ipo.id);
      toast("IPO deleted", { action: { label: "Undo", run: () => { undo().catch(() => {}); } } });
      then?.();
    } catch (e) { toast(friendlyError(e), { error: true }); }
  } }] });
}

export async function askFor(name: string, amount: number, ipos: string[]) {
  await away(() => Share.share({ message: dueText(name, rupees(amount), ipos) })).catch(() => {});
}

export async function shareIpoCsv(list: Ipo[]) {
  const { File, Paths } = await import("expo-file-system");
  let f: InstanceType<typeof File> | undefined;
  try {
    f = new File(Paths.cache, "kozu-ipos.csv");
    f.write(ipoCsv(list));
    await away(() => Sharing.shareAsync(f!.uri, { mimeType: "text/csv", dialogTitle: "IPO records" }));
  } catch (e) {
    toast(friendlyError(e, "Could not share the file. Try again."), { error: true });
  } finally {
    try { f?.delete(); } catch {}
  }
}
