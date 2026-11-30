'use client';

import { Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams, useSearchParams } from 'next/navigation';
import Header from '@/components/layout/Header';
import { HotelDetail } from '@/features/stays/components/HotelDetail';
import { parseStayQuery } from '@/features/stays/lib/params';

function HotelDetailContent() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  return (
    <HotelDetail
      hotelId={id}
      recommendationId={searchParams.get("recommendationId") ?? undefined}
      query={parseStayQuery(new URLSearchParams(searchParams.toString()))}
    />
  );
}

export default function HotelDetailPage() {
  const { t } = useTranslation('stays');
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen flex-col bg-background">
          <Header />
          <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
            {t('loading.hotel')}
          </div>
        </div>
      }
    >
      <HotelDetailContent />
    </Suspense>
  );
}
