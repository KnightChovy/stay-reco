import type { Metadata } from 'next';
import Link from 'next/link';
import InfoPage from '@/features/info/InfoPage';
import { SUPPORT_CONTACT as SUPPORT } from '@/features/account/support-contact';

export const metadata: Metadata = {
  title: 'Trung tâm trợ giúp | StayReco',
};

export default function SupportPage() {
  return (
    <InfoPage
      eyebrow="Hỗ trợ"
      title="Trung tâm trợ giúp"
      intro="Câu trả lời cho những câu hỏi thường gặp về đặt phòng, thanh toán và huỷ phòng. Chưa thấy điều bạn cần? Liên hệ chúng tôi ở cuối trang."
      sections={[
        {
          id: 'booking',
          title: 'Đặt phòng',
          body: (
            <>
              <p>
                <strong>Làm sao để đặt phòng?</strong> Tìm khách sạn ở <Link href="/search">trang tìm kiếm</Link>, chọn
                loại phòng và số phòng, rồi điền thông tin khách và thanh toán. Bạn cần đăng nhập bằng tài khoản khách hàng.
              </p>
              <p>
                <strong>Xem lại đơn đặt phòng ở đâu?</strong> Vào <Link href="/account/bookings">Chuyến đi của tôi</Link>{' '}
                trong tài khoản. Mỗi đơn có mã đặt phòng và mã QR để xuất trình khi nhận phòng.
              </p>
            </>
          ),
        },
        {
          id: 'payment',
          title: 'Thanh toán',
          body: (
            <>
              <p>
                StayReco nhận chuyển khoản ngân hàng qua mã VietQR và thanh toán bằng ví StayReco. Mọi khoản thanh toán đều
                bằng VND.
              </p>
              <p>
                Đơn được giữ phòng trong một khoảng thời gian ngắn; nếu chưa thanh toán xong, phòng sẽ được mở bán lại. Mã
                giảm giá và điểm StayMiles được áp dụng ngay ở bước đặt phòng.
              </p>
            </>
          ),
        },
        {
          id: 'cancellation',
          title: 'Huỷ phòng và hoàn tiền',
          body: (
            <p>
              Điều kiện huỷ của từng khách sạn hiển thị trước khi bạn thanh toán. Khi huỷ, StayReco cho biết số tiền được
              hoàn và phí (nếu có) trước khi bạn xác nhận. Tiền hoàn được trả vào ví StayReco của bạn.
            </p>
          ),
        },
        {
          id: 'account',
          title: 'Tài khoản',
          body: (
            <p>
              Quên mật khẩu? Dùng <Link href="/forgot-password">Quên mật khẩu</Link> để nhận mã đặt lại qua email. Thông tin
              cá nhân, mật khẩu và các thiết bị đang đăng nhập được quản lý trong{' '}
              <Link href="/account/profile">tài khoản</Link>.
            </p>
          ),
        },
        {
          id: 'contact',
          title: 'Liên hệ hỗ trợ 24/7',
          body: (
            <>
              <p>Đội ngũ hỗ trợ của StayReco luôn sẵn sàng giúp bạn:</p>
              <ul>
                <li>
                  Hotline: <a href={SUPPORT.hotlineHref}>{SUPPORT.hotline}</a>
                </li>
                <li>
                  Email: <a href={`mailto:${SUPPORT.email}`}>{SUPPORT.email}</a>
                </li>
                <li>
                  Trợ lý AI: <Link href="/assistant">trò chuyện ngay</Link>
                </li>
              </ul>
            </>
          ),
        },
      ]}
    />
  );
}
