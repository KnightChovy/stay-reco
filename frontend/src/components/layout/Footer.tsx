'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';

const footerGroups = [
  {
    id: 'footer-about',
    titleKey: 'footer.about.title',
    links: [
      { href: '/about', labelKey: 'footer.about.about' },
      { href: '/careers', labelKey: 'footer.about.careers' },
      { href: '/press', labelKey: 'footer.about.press' },
      { href: '/partners', labelKey: 'footer.about.partners' },
    ],
  },
  {
    id: 'footer-explore',
    titleKey: 'footer.explore.title',
    links: [
      { href: '/destinations', labelKey: 'footer.explore.destinations' },
      { href: '/recommendations', labelKey: 'footer.explore.recommendations' },
      { href: '/boutique-hotels', labelKey: 'footer.explore.boutique' },
      { href: '/travel-guide', labelKey: 'footer.explore.guide' },
    ],
  },
  {
    id: 'footer-support',
    titleKey: 'footer.support.title',
    links: [
      { href: '/support', labelKey: 'footer.support.help' },
      { href: '/privacy-policy', labelKey: 'footer.support.privacy' },
      { href: '/terms-of-service', labelKey: 'footer.support.terms' },
      { href: '/contact', labelKey: 'footer.support.contact' },
    ],
  },
];

export default function Footer() {
  const { t } = useTranslation('common');
  const currentYear = new Date().getFullYear();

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
                  <li key={link.href}>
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

        <div className="mt-10 flex flex-col gap-4 border-t border-border pt-5 text-sm text-muted-foreground lg:mt-11 lg:flex-row lg:items-center lg:justify-between">
          <p className="leading-6">
            {t('footer.copyright', { year: currentYear })}
          </p>
          <div
            className="flex shrink-0 items-center gap-4"
            aria-label={t('footer.localeAria')}
          >
            <button
              type="button"
              className="rounded-sm transition-colors hover:text-primary focus-visible:outline-none"
            >
              Tiếng Việt (VN)
            </button>
            <span aria-hidden="true">•</span>
            <button
              type="button"
              className="rounded-sm transition-colors hover:text-primary focus-visible:outline-none"
            >
              VND (₫)
            </button>
          </div>
        </div>
      </div>
    </footer>
  );
}
