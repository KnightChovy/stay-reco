import type { Metadata } from 'next';
import Link from 'next/link';
import InfoPage from '@/features/info/InfoPage';
import { SUPPORT_CONTACT as SUPPORT } from '@/features/account/support-contact';

export const metadata: Metadata = {
  title: 'Điều khoản dịch vụ | StayReco',
};

export default function TermsOfServicePage() {
  return (
    <InfoPage
      eyebrow="Pháp lý"
      title="Điều khoản dịch vụ"
      intro="Khi tạo tài khoản hoặc đặt phòng trên StayReco, bạn đồng ý với các điều khoản dưới đây."
      note="Cập nhật lần cuối: 02/12/2026"
      sections={[
        {
          id: 'account',
          title: 'Tài khoản',
          body: (
            <p>
              Bạn chịu trách nhiệm về tính chính xác của thông tin đăng ký và giữ bí mật mật khẩu. StayReco có thể tạm ngưng
              tài khoản có dấu hiệu gian lận hoặc vi phạm điều khoản.
            </p>
          ),
        },
        {
          id: 'booking',
          title: 'Đặt phòng và thanh toán',
          body: (
            <>
              <p>
                Đơn đặt phòng được xác nhận khi thanh toán thành công. Giá hiển thị bằng VND và đã gồm thuế; phí dịch vụ
                thêm (nếu có) được ghi rõ trước khi thanh toán.
              </p>
              <p>Khách sạn chịu trách nhiệm cung cấp phòng và dịch vụ đúng như mô tả trên StayReco.</p>
            </>
          ),
        },
        {
          id: 'cancellation',
          title: 'Huỷ phòng và hoàn tiền',
          body: (
            <p>
              Mỗi khách sạn có chính sách huỷ riêng, hiển thị trước khi bạn đặt. Số tiền hoàn được tính theo chính sách đó
              tại thời điểm huỷ và trả vào ví StayReco. Xem thêm ở{' '}
              <Link href="/support#cancellation">Trung tâm trợ giúp</Link>.
            </p>
          ),
        },
        {
          id: 'reviews',
          title: 'Đánh giá và nội dung',
          body: (
            <p>
              Chỉ khách đã lưu trú mới được đánh giá. Nội dung xúc phạm, sai sự thật hoặc quảng cáo có thể bị ẩn sau khi được
              báo cáo và xem xét.
            </p>
          ),
        },
        {
          id: 'disputes',
          title: 'Khiếu nại',
          body: (
            <p>
              Nếu gặp sự cố với kỳ lưu trú, bạn có thể gửi báo cáo sự cố từ trang đơn đặt phòng hoặc liên hệ{' '}
              <a href={`mailto:${SUPPORT.email}`}>{SUPPORT.email}</a>. StayReco sẽ xem xét bằng chứng từ cả hai bên trước
              khi quyết định.
            </p>
          ),
        },
      ]}
    />
  );
}
