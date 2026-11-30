import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Language = "vi" | "en";
export type Currency = "VND" | "USD";

/** Fixed rate for showing prices in USD; payments are always made in VND. */
export const VND_PER_USD = 25_000;

type PreferencesState = {
  language: Language;
  currency: Currency;
  setLanguage: (language: Language) => void;
  setCurrency: (currency: Currency) => void;
};

/** The header's language and currency picks, kept in this browser. */
export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      language: "vi",
      currency: "VND",
      setLanguage: (language) => set({ language }),
      setCurrency: (currency) => set({ currency }),
    }),
    // Read after the first render, so the server HTML (Vietnamese, VND) and the first client render agree.
    { name: "stayreco-preferences", skipHydration: true },
  ),
);
