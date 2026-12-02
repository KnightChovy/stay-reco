'use client';

import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { usePreferencesStore } from '@/lib/preferences-store';

const footerGroups = [
  {
    id: 'footer-about',
    titleKey: 'footer.about.title',
    links: [
      { href: '/about', labelKey: 'footer.about.about' },
      { href: '/about#careers', labelKey: 'footer.about.careers' },
      { href: '/blog', labelKey: 'footer.about.press' },
      { href: '/register/partner', labelKey: 'footer.about.partners' },
    ],
  },
  {
    id: 'footer-explore',
    titleKey: 'footer.explore.title',
    links: [
      { href: '/search', labelKey: 'footer.explore.destinations' },
      { href: '/recommendations', labelKey: 'footer.explore.recommendations' },
      { href: '/search?sort=star-desc', labelKey: 'footer.explore.boutique' },
      { href: '/blog', labelKey: 'footer.explore.guide' },
    ],
  },
  {
    id: 'footer-support',
    titleKey: 'footer.support.title',
    links: [
      { href: '/support', labelKey: 'footer.support.help' },
      { href: '/privacy-policy', labelKey: 'footer.support.privacy' },
      { href: '/terms-of-service', labelKey: 'footer.support.terms' },
      { href: '/support#contact', labelKey: 'footer.support.contact' },
    ],
  },
];

export default function Footer() {
  const { t } = useTranslation('common');
  const currentYear = new Date().getFullYear();
  const language = usePreferencesStore((state) => state.language);
  const setLanguage = usePreferencesStore((state) => state.setLanguage);

  return (
    <footer className="border-t border-border bg-white text-foreground">
      <div className="mx-auto max-w-[100rem] px-4 py-10 sm:px-8 lg:px-8 lg:py-11">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-[1.75fr_0.8fr_1fr_0.8fr] lg:gap-12">
          <div className="max-w-[25rem]">
            <Link
              href="/"
              className="inline-block rounded-md focus-visible:outline-none"
              aria-label={t('header.homeAria')}
            >
              <Image
                src="/images/logo_stayreco.png"
                alt="StayReco"
                width={2055}
                height={765}
                className="h-auto w-24"
              />
            </Link>
            <p className="mt-4 text-sm leading-6 text-muted-foreground">
              {t('footer.tagline')}
            </p>
          </div>

          {footerGroups.map((group) => (
            <section
              key={group.id}
              aria-labelledby={group.id}
            >
              <h2
                id={group.id}
                className="text-base font-semibold text-foreground"
              >
                {t(group.titleKey)}
              </h2>
              <ul className="mt-4 space-y-2.5">
                {group.links.map((link) => (
                  <li key={link.labelKey}>
                    <Link
                      href={link.href}
                      className="rounded-sm text-sm leading-5 text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none"
                    >
                      {t(link.labelKey)}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {/* Right padding keeps the language buttons clear of the floating AI button (fixed bottom-right). */}
        <div className="mt-10 flex flex-col gap-4 border-t border-border pt-5 pr-20 text-sm text-muted-foreground sm:pr-24 lg:mt-11 lg:flex-row lg:items-center lg:justify-between">
          <p className="leading-6">
            {t('footer.copyright', { year: currentYear })}
          </p>
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label={t('footer.localeAria')}>
            {(['vi', 'en'] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLanguage(code)}
                aria-pressed={language === code}
                className={cn(
                  'min-h-10 rounded-md px-2 transition-colors hover:text-primary focus-visible:outline-none',
                  language === code && 'font-semibold text-foreground',
                )}
              >
                {code === 'vi' ? 'Tiếng Việt (VN)' : 'English (EN)'}
              </button>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
