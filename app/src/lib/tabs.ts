// Which home page shows (Today, Khata, Wallet, Notes), so any screen can switch it.
import { create } from "zustand";

export const TAB_NAMES = ["today", "khata", "wallet", "notes"] as const;
export type TabName = (typeof TAB_NAMES)[number];

export const useTabs = create<{ index: number; go(i: number | TabName): void; writing: boolean; setWriting(w: boolean): void }>((set) => ({
  index: 0,
  go: (i) => set({ index: typeof i === "number" ? i : TAB_NAMES.indexOf(i) }),
  // True while "Write your day" holds text: the floating + steps aside so it never covers Send.
  writing: false,
  setWriting: (writing) => set({ writing }),
}));
