import { Injectable } from '@nestjs/common';
import { MailComposer } from '../mail/mail-composer';
import { MailService } from '../mail/mail.service';

export type VerificationOutcome =
  'APPROVED' | 'REJECTED' | 'NEEDS_REVISION' | 'REVERIFICATION';

const SUBJECT: Record<VerificationOutcome, (hotel: string) => string> = {
  APPROVED: (hotel) => `Khách sạn ${hotel} đã được xác minh`,
  REJECTED: (hotel) => `Hồ sơ xác minh khách sạn ${hotel} không được duyệt`,
  NEEDS_REVISION: (hotel) => `Hồ sơ xác minh khách sạn ${hotel} cần bổ sung`,
  REVERIFICATION: (hotel) => `Khách sạn ${hotel} cần xác minh lại`,
};

const BODY: Record<VerificationOutcome, (hotel: string) => string[]> = {
  APPROVED: (hotel) => [
    `Hồ sơ xác minh của khách sạn ${hotel} đã được duyệt.`,
    'Khách sạn chưa hiển thị với khách: khi đã sẵn sàng (ít nhất 3 ảnh, có loại phòng có giá và phòng), hãy bấm "Mở bán" hoặc lên lịch mở bán trong trang quản lý khách sạn.',
  ],
  REJECTED: (hotel) => [
    `Hồ sơ xác minh của khách sạn ${hotel} không được duyệt.`,
  ],
  NEEDS_REVISION: (hotel) => [
    `Hồ sơ xác minh của khách sạn ${hotel} cần chỉnh sửa trước khi được duyệt.`,
    'Hãy cập nhật thông tin hoặc giấy tờ theo lý do bên dưới rồi gửi lại hồ sơ.',
  ],
  REVERIFICATION: (hotel) => [
    `Khách sạn ${hotel} cần được xác minh lại.`,
    'Khách sạn vẫn hoạt động trong thời gian này; hãy gửi hồ sơ xác minh cập nhật.',
  ],
};

/** Emails the partner each verification decision (decided 2026-10-20), with the reviewer's reason. */
@Injectable()
export class VerificationMailer {
  constructor(
    private readonly mail: MailService,
    private readonly composer: MailComposer,
  ) {}

  /**
   * Goes to the notification email of the request, which may not be an account: no name to greet. MailService never
   * throws, so a mail problem cannot undo a decision already saved.
   */
  send(
    to: string,
    outcome: VerificationOutcome,
    hotelName: string,
    reason: string | null,
  ) {
    return this.mail.send(
      this.composer.compose(to, SUBJECT[outcome](hotelName), {
        greeting: 'Xin chào quý đối tác,',
        blocks: [
          ...BODY[outcome](hotelName),
          ...(reason
            ? [{ facts: [['Lý do', reason]] as [string, string][] }]
            : []),
          {
            action: 'Xem hồ sơ xác minh',
            url: `${this.composer.webApp()}/partner/verification`,
          },
        ],
        reason: `Bạn nhận email này vì địa chỉ này là email nhận thông báo của khách sạn ${hotelName} trên StayReco.`,
      }),
    );
  }
}
