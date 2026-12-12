// Hand-off between capture, review and the day page (kept in memory only).
import { create } from "zustand";
import type { Proposal } from "./parse";
import { today } from "./money";

type Draft = {
  day: string;
  setDay(d: string): void;
  proposals: Proposal[];
  words: string[];
  text: string;
  source: "diary" | "voice" | "scan" | "sms" | "import";
  photo?: string; // base64 of a bill to keep with the entry
  pendingIds: string[];
  /** Kozu AI is still reading; its answer replaces the proposals when it comes. */
  refining?: boolean;
  /** For a long story: Kozu AI's own reading, offered next to the quick one instead of replacing it. */
  aiAlt?: Proposal[];
  /** Why Kozu AI could not add its reading (the quick reading is still there). */
  aiNote?: string;
  set(p: Partial<Omit<Draft, "set" | "setDay">>): void;
};

export const useDraft = create<Draft>((set) => ({
  day: today(),
  setDay: (day) => set({ day }),
  proposals: [],
  words: [],
  text: "",
  source: "diary",
  pendingIds: [],
  set: (p) => set(p),
}));
