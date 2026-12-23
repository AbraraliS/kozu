// Which home page shows (Today, Khata, Wallet, Notes), so any screen can switch it.
import { create } from "zustand";

export const TAB_NAMES = ["today", "khata", "wallet", "notes"] as const;
export type TabName = (typeof TAB_NAMES)[number];

export const useTabs = create<{ index: number; go(i: number | TabName): void; writing: boolean; setWriting(w: boolean): void; hold: boolean; setHold(h: boolean): void }>((set) => ({
  index: 0,
  go: (i) => set({ index: typeof i === "number" ? i : TAB_NAMES.indexOf(i) }),
  // True while "Write your day" holds text: the floating + steps aside so it never covers Send.
  writing: false,
  setWriting: (writing) => set({ writing }),
  // True while a finger is on a sideways strip inside a page (the week strip): the page swipe waits.
  hold: false,
  setHold: (hold) => set({ hold }),
}));

/** The Wallet folder that is open: "" for my own cards, or a person's name (Ammi, Bhai). */
export const useWalletFolder = create<{ folder: string; open(f: string): void }>((set) => ({ folder: "", open: (folder) => set({ folder }) }));
/** Whose an item is: "" means mine. Names compare without case. */
export const ownerOf = (c: { owner?: string }) => String(c.owner || "").trim();

/** The Notes tab holds two books: notes and the diary. */
export const useNotesView = create<{ view: "notes" | "diary"; set(v: "notes" | "diary"): void }>((set) => ({ view: "notes", set: (view) => set({ view }) }));
