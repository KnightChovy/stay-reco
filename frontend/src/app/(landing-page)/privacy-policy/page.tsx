import type { Metadata } from 'next';
import Link from 'next/link';
import InfoPage from '@/features/info/InfoPage';
import { SUPPORT_CONTACT as SUPPORT } from '@/features/account/support-contact';

export const metadata: Metadata = {
  title: 'Chính sách bảo mật | StayReco',
};

export default function PrivacyPolicyPage() {
  return (
    <InfoPage
      eyebrow="Pháp lý"
      title="Chính sách bảo mật"
      intro="Chính sách này cho biết StayReco thu thập những thông tin nào, dùng vào việc gì và bạn có những quyền gì với dữ liệu của mình."
      note="Cập nhật lần cuối: 02/12/2026"
      sections={[
        {
          id: 'collect',
          title: 'Thông tin chúng tôi thu thập',
          body: (
            <ul>
              <li>Thông tin tài khoản: họ tên, email, số điện thoại, ngày sinh.</li>
              <li>Thông tin đặt phòng: khách sạn, ngày lưu trú, số khách, lịch sử thanh toán và hoàn tiền.</li>
              <li>Sở thích du lịch bạn chọn: điểm đến, phong cách, tiện nghi, ngân sách.</li>
              <li>Đánh giá, ảnh và tin nhắn bạn gửi cho trợ lý AI hoặc khách sạn.</li>
            </ul>
          ),
        },
        {
          id: 'use',
          title: 'Mục đích sử dụng',
          body: (
            <ul>
              <li>Xử lý đặt phòng, thanh toán, huỷ phòng và hoàn tiền.</li>
              <li>Gợi ý khách sạn phù hợp với chuyến đi và sở thích của bạn.</li>
              <li>Gửi thông báo về đơn đặt phòng và hỗ trợ khi bạn cần.</li>
              <li>Phát hiện gian lận và bảo vệ an toàn cho tài khoản.</li>
            </ul>
          ),
        },
        {
          id: 'share',
          title: 'Chia sẻ thông tin',
          body: (
            <p>
              Khách sạn bạn đặt chỉ nhận những thông tin cần cho việc đón khách (tên, số điện thoại, ngày lưu trú). StayReco
              không bán dữ liệu cá nhân cho bên thứ ba.
            </p>
          ),
        },
        {
          id: 'rights',
          title: 'Quyền của bạn',
          body: (
            <p>
              Bạn có thể xem và sửa thông tin cá nhân trong <Link href="/account/profile">tài khoản</Link>, sửa sở thích ở{' '}
              <Link href="/account/preferences">Sở thích</Link>, và đăng xuất khỏi các thiết bị khác ở{' '}
              <Link href="/account/security">Bảo mật</Link>. Để yêu cầu xoá tài khoản, hãy gửi email tới{' '}
              <a href={`mailto:${SUPPORT.email}`}>{SUPPORT.email}</a>.
            </p>
          ),
        },
        {
          id: 'security',
          title: 'Bảo mật dữ liệu',
          body: (
            <p>
              Mật khẩu được lưu dưới dạng băm, thông tin tài khoản ngân hàng của đối tác được mã hoá. Kết nối giữa trình
              duyệt và StayReco được mã hoá bằng HTTPS.
            </p>
          ),
        },
      ]}
    />
  );
}
