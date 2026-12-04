// The update state shared by Settings and the launch check (once a day, quietly).
import * as SecureStore from "expo-secure-store";
import { create } from "zustand";
import { findUpdate, type Release } from "./update";
import { currentVersion } from "./installer";

const KEY = "kozu.updateCheckedAt";
type S = { rel: Release | null; checking: boolean; checkedAt: number; check(force?: boolean): Promise<Release | null> };

export const useUpdate = create<S>((set, get) => ({
  rel: null,
  checking: false,
  checkedAt: 0,
  async check(force) {
    if (get().checking) return get().rel;
    if (!force) {
      const last = Number((await SecureStore.getItemAsync(KEY)) || 0);
      if (Date.now() - last < 20 * 3600_000 && get().checkedAt) return get().rel;
    }
    set({ checking: true });
    try {
      const rel = await findUpdate(currentVersion());
      const now = Date.now();
      set({ rel, checkedAt: now });
      await SecureStore.setItemAsync(KEY, String(now));
      return rel;
    } finally {
      set({ checking: false });
    }
  },
}));
