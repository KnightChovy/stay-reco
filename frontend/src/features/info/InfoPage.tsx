import type { ReactNode } from 'react';
import Link from 'next/link';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';

export type InfoSection = {
  /** Anchor the footer links to, e.g. `careers` for `/about#careers`. */
  id: string;
  title: string;
  body: ReactNode;
};

type InfoPageProps = {
  eyebrow: string;
  title: string;
  intro: string;
  /** Shown under the intro, e.g. "Cập nhật lần cuối: …" on the legal pages. */
  note?: string;
  sections: InfoSection[];
};

/**
 * The static pages linked from the site footer (about, help, privacy, terms): the site Header and Footer, a title and
 * the sections with an in-page table of contents from `lg`.
 */
export default function InfoPage({ eyebrow, title, intro, note, sections }: InfoPageProps) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-marketplace flex-grow px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <header className="max-w-3xl">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">{eyebrow}</p>
          <h1 className="mt-2 text-3xl font-bold leading-tight sm:text-4xl">{title}</h1>
          <p className="mt-4 text-base leading-7 text-muted-foreground">{intro}</p>
          {note ? <p className="mt-2 text-sm text-muted-foreground">{note}</p> : null}
        </header>

        <div className="mt-10 grid gap-10 lg:grid-cols-[14rem_1fr]">
          <nav aria-label="Mục lục" className="hidden lg:block">
            <ul className="sticky top-24 space-y-1 border-l border-border">
              {sections.map((section) => (
                <li key={section.id}>
                  <Link
                    href={`#${section.id}`}
                    className="-ml-px block border-l-2 border-transparent py-1.5 pl-4 text-sm text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                  >
                    {section.title}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="max-w-3xl space-y-10">
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="scroll-mt-24">
                <h2 className="text-xl font-semibold">{section.title}</h2>
                <div className="mt-3 space-y-3 text-base leading-7 text-muted-foreground [&_a]:font-medium [&_a]:text-primary [&_a:hover]:underline [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-foreground">
                  {section.body}
                </div>
              </section>
            ))}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
