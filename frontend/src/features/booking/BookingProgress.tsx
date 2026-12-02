'use client';

import { Check } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useTranslation } from 'react-i18next';

const steps = [
  { key: 'details', href: '/booking' },
  { key: 'payment', href: '/booking/payment' },
  { key: 'confirmation', href: '/booking/confirmation' },
];

export default function BookingProgress() {
  const { t } = useTranslation('booking');
  const pathname = usePathname();
  const activeStep = pathname.includes('/confirmation') ? 2 : pathname.includes('/payment') ? 1 : 0;

  return (
    <nav aria-label={t('progress.aria')} className="border-b border-border/80 bg-white">
      <div className="mx-auto flex max-w-marketplace items-center px-4 py-4 sm:px-6">
        {steps.map((step, index) => {
          const complete = index < activeStep;
          const active = index === activeStep;

          return (
            <div key={step.href} className="flex min-w-0 flex-1 items-center last:flex-none">
              <div className={`flex items-center gap-2 sm:gap-2.5 ${active ? 'text-primary' : complete ? 'text-emerald-700' : 'text-muted-foreground'}`}>
                <span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${active ? 'bg-primary text-primary-foreground' : complete ? 'bg-emerald-50 text-emerald-700' : 'bg-muted text-muted-foreground'}`}>
                  {complete ? <Check className="size-4" /> : index + 1}
                </span>
                <span className={`hidden text-sm sm:block ${active ? 'font-bold' : 'font-medium'}`}>{t(`progress.${step.key}`)}</span>
              </div>
              {index < steps.length - 1 && <span className={`mx-2 h-0.5 flex-1 rounded-full sm:mx-4 ${index < activeStep ? 'bg-emerald-600' : 'bg-border'}`} />}
            </div>
          );
        })}
      </div>
    </nav>
  );
}
