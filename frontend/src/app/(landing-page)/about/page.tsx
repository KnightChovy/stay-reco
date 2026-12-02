import type { Metadata } from 'next';
import Link from 'next/link';
import InfoPage from '@/features/info/InfoPage';
import { SUPPORT_CONTACT as SUPPORT } from '@/features/account/support-contact';

export const metadata: Metadata = {
  title: 'Giới thiệu | StayReco',
};

export default function AboutPage() {
  return (
    <InfoPage
      eyebrow="Về StayReco"
      title="Chốn nghỉ hợp gu, giá rõ ràng"
      intro="StayReco là nền tảng đặt phòng khách sạn và boutique stay tại Việt Nam, gợi ý nơi ở theo chuyến đi và sở thích của từng khách."
      sections={[
        {
          id: 'mission',
          title: 'Chúng tôi làm gì',
          body: (
            <>
              <p>
                StayReco kết nối du khách với các khách sạn đã được xác minh. Khách tìm, so sánh và đặt phòng; khách sạn
                quản lý phòng, giá, khuyến mãi và đón khách trên cùng một nền tảng.
              </p>
              <ul>
                <li>
                  <strong>Gợi ý cá nhân hoá:</strong> danh sách <Link href="/recommendations">Gợi ý cho bạn</Link> dựa
                  trên những chuyến đi và sở thích bạn chọn.
                </li>
                <li>
                  <strong>Trợ lý AI:</strong> hỏi đáp, tìm phòng và đặt phòng ngay trong <Link href="/assistant">cuộc trò chuyện</Link>.
                </li>
                <li>
                  <strong>Giá minh bạch:</strong> giá hiển thị đã gồm thuế, điều kiện huỷ phòng ghi rõ trước khi thanh toán.
                </li>
              </ul>
            </>
          ),
        },
        {
          id: 'partners',
          title: 'Dành cho khách sạn',
          body: (
            <p>
              Khách sạn muốn bán phòng trên StayReco có thể{' '}
              <Link href="/register/partner">đăng ký trở thành đối tác</Link>. Hồ sơ được đội ngũ StayReco xác minh trước
              khi khách sạn được mở bán.
            </p>
          ),
        },
        {
          id: 'careers',
          title: 'Cơ hội nghề nghiệp',
          body: (
            <p>
              StayReco hiện chưa có vị trí tuyển dụng đang mở. Nếu bạn muốn cùng xây dựng sản phẩm, hãy gửi CV về{' '}
              <a href={`mailto:${SUPPORT.email}?subject=${encodeURIComponent('Ứng tuyển StayReco')}`}>{SUPPORT.email}</a>,
              chúng tôi sẽ liên hệ khi có vị trí phù hợp.
            </p>
          ),
        },
      ]}
    />
  );
}
