'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n';
import { usePreferencesStore } from '@/lib/preferences-store';

/**
 * Applies the header's language and currency. Labels and prices are also read by plain helpers outside hooks, so a
 * change of either re-mounts the page to show them again.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const language = usePreferencesStore((state) => state.language);
  const currency = usePreferencesStore((state) => state.currency);
  // The page re-mounts once i18next has switched, so helpers that call `i18n.t` outside a hook follow too.
  const [applied, setApplied] = useState(i18n.language);

  useEffect(() => {
    void usePreferencesStore.persist.rehydrate();
  }, []);

  useEffect(() => {
    const onChange = (next: string) => setApplied(next);
    i18n.on('languageChanged', onChange);
    return () => i18n.off('languageChanged', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    if (i18n.language !== language) void i18n.changeLanguage(language);
  }, [language]);

  return (
    <I18nextProvider i18n={i18n}>
      <Fragment key={`${applied}-${currency}`}>{children}</Fragment>
    </I18nextProvider>
  );
}
