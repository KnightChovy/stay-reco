import type { Metadata } from 'next';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import PromotionsContent from './PromotionsContent';

export const metadata: Metadata = {
  title: 'Ưu đãi | StayReco',
};

/** Deals: the customer's codes and points, and good-value stays to use them on. */
export default function PromotionsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#fafbfc] text-[#2D3748]">
      <Header />
      <main className="mx-auto w-full max-w-marketplace flex-grow px-4 py-6 sm:px-6 lg:px-8">
        <PromotionsContent />
      </main>
      <Footer />
    </div>
  );
}
