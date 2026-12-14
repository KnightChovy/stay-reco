import type { Metadata } from 'next';
import { Suspense } from 'react';
import ManagerPartners from '@/features/manager/partners/ManagerPartners';

export const metadata: Metadata = { title: 'Đối tác khách sạn' };

export default function Page() {
  return (
    <Suspense>
      <ManagerPartners />
    </Suspense>
  );
}
