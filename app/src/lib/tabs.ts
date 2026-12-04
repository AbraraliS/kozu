// Which home page shows (Today, Khata, Wallet, Notes), so any screen can switch it.
import { create } from "zustand";

export const TAB_NAMES = ["today", "khata", "wallet", "notes"] as const;
export type TabName = (typeof TAB_NAMES)[number];

export const useTabs = create<{ index: number; go(i: number | TabName): void }>((set) => ({
  index: 0,
  go: (i) => set({ index: typeof i === "number" ? i : TAB_NAMES.indexOf(i) }),
}));
