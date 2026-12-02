import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Language = "vi" | "en";
type PreferencesState = {
  language: Language;
  setLanguage: (language: Language) => void;
};

/** The header's language pick, kept in this browser. */
export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      language: "vi",
      setLanguage: (language) => set({ language }),
    }),
    // Read after the first render, so the server HTML (Vietnamese) and the first client render agree.
    { name: "stayreco-preferences", skipHydration: true },
  ),
);
