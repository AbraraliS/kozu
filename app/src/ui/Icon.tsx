// Icons: Phosphor (MIT, phosphoricons.com), one name per meaning so screens never pick raw glyphs.
// Only the icons and weights Kozu draws are in the app (icon-paths.ts, made by scripts/icons.mjs).
import { memo } from "react";
import type { ColorValue, StyleProp, ViewStyle } from "react-native";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { catOf, isCustomCat, type TxnKind } from "../lib/money";
import { ICONS, PATHS } from "./icon-paths";

type Weight = "regular" | "bold" | "fill" | "duotone";
export type IconName = keyof typeof ICONS;

/** weight: "regular" for most, "fill" for a chosen tab, "duotone" inside tinted bubbles. */
export const Icon = memo(function Icon({ name, size = 22, color, style, weight = "regular" }: { name: IconName; size?: number; color: ColorValue; style?: StyleProp<ViewStyle>; weight?: Weight }) {
  const p = PATHS[ICONS[name] || ICONS.other];
  const icon = (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      {weight === "duotone" && p.s ? <Path d={p.s} fill={color} opacity={0.2} /> : null}
      <Path d={weight === "fill" ? p.f : weight === "duotone" ? p.d : (weight === "bold" && p.b) || p.r} fill={color} />
    </Svg>
  );
  return style ? <View style={style}>{icon}</View> : icon;
});

// Category and account-kind icon names used by the money model.
export const CATEGORY_ICON: Record<string, IconName> = {
  Food: "food", Groceries: "cart", Fuel: "fuel", Travel: "travel", Bills: "bolt", Rent: "home", Shopping: "bag",
  Health: "medical", Education: "school", EMI: "bank", Subscriptions: "repeat", Family: "family", Business: "shop",
  Charity: "heart", "Fees & tax": "tax", Other: "other", Salary: "salary", Sales: "shop", Freelance: "laptop",
  Interest: "percent", Refund: "refund", Gift: "gift", "IPO profit": "invest", "IPO loss": "invest",
};
/** Icons offered for a new category. */
export const CAT_ICON_CHOICES: IconName[] = ["tag", "food", "cart", "bag", "car", "bike", "travel", "home", "bolt", "medical", "health", "school", "family", "heart", "gift", "shop", "laptop", "ticket", "receipt", "star", "medal", "globe", "box", "salary", "percent", "cash"];
/** The icon for a category: built-in ones by name, the person's own by what they picked. */
export function catIcon(kind: TxnKind, name?: string): IconName {
  if (name && CATEGORY_ICON[name]) return CATEGORY_ICON[name];
  const own = isCustomCat(kind, name) ? catOf(kind, name)[1] : "";
  return own in ICONS ? (own as IconName) : isCustomCat(kind, name) ? "tag" : "other";
}
export const KIND_ICON: Record<string, IconName> = {
  cash: "cash", bank: "bank", wallet: "upi", card: "card", loan: "loan", investment: "invest", gold: "gold",
  person: "person", business: "shop", other: "box",
};
export const CARD_ICON: Record<string, IconName> = {
  payment: "card", account: "bank", aadhaar: "id", pan: "badge", dl: "car", passport: "globe", voter: "vote",
  rc: "bike", insurance: "shield", health: "health", loyalty: "tag", membership: "medal", ticket: "ticket",
  warranty: "receipt", other: "folder", login: "lock", netbank: "bank", apikey: "lock", seed: "shield",
};
