import { blocksFromLines, type MailContent, renderMail } from './mail-layout';

const brand = { webAppUrl: 'https://stayreco.test' };

describe('renderMail', () => {
  const content: MailContent = {
    greeting: 'Xin chào An,',
    blocks: [
      'Đơn đặt phòng SR-1 đã được xác nhận.',
      {
        facts: [
          ['Khách sạn', 'Riverside'],
          ['Đã thanh toán', '2.000.000 ₫'],
        ],
      },
      { caption: 'Mã xác thực của bạn', code: '123456' },
      { action: 'Xem đơn', url: 'https://stayreco.test/account/bookings/1' },
      { note: 'Mã có hiệu lực trong 10 phút.' },
    ],
    reason: 'Bạn nhận email này vì đã đặt phòng qua StayReco.',
  };

  it('writes the same content as plain text, with the footer', () => {
    const { text } = renderMail(content, brand);

    expect(text).toBe(
      [
        'Xin chào An,',
        'Đơn đặt phòng SR-1 đã được xác nhận.',
        'Khách sạn: Riverside\nĐã thanh toán: 2.000.000 ₫',
        'Mã xác thực của bạn: 123456',
        'Xem đơn: https://stayreco.test/account/bookings/1',
        'Mã có hiệu lực trong 10 phút.',
        [
          '--',
          'StayReco · https://stayreco.test',
          'Bạn nhận email này vì đã đặt phòng qua StayReco.',
          'Cần hỗ trợ? Truy cập https://stayreco.test.',
          'StayReco không bao giờ yêu cầu bạn cung cấp mật khẩu hay mã xác thực qua email, tin nhắn hoặc điện thoại.',
        ].join('\n'),
      ].join('\n\n'),
    );
  });

  it('writes a branded HTML page with the button, the code and the footer', () => {
    const { html } = renderMail(content, {
      ...brand,
      replyTo: 'hotro@stayreco.test',
    });

    expect(html).toMatch(/^<!DOCTYPE html><html lang="vi">/);
    expect(html).toContain('>Xem đơn</a>');
    expect(html).toContain('href="https://stayreco.test/account/bookings/1"');
    expect(html).toContain('>123456</p>');
    expect(html).toContain('>Riverside</td>');
    // The preview line mail apps show next to the subject.
    expect(html).toContain(
      'opacity:0;">Đơn đặt phòng SR-1 đã được xác nhận.</div>',
    );
    expect(html).toContain(
      'Cần hỗ trợ? Trả lời email này hoặc viết tới hotro@stayreco.test.',
    );
    expect(html).toContain('StayReco không bao giờ yêu cầu');
  });

  it('escapes what people typed, and never links anything but a web address', () => {
    const { html } = renderMail(
      {
        blocks: [
          'Lý do: <script>alert(1)</script> & "quotes"',
          { facts: [['Ghi chú', '<img src=x onerror=alert(1)>']] },
          { action: 'Mở', url: 'javascript:alert(1)' },
        ],
        reason: 'r',
      },
      brand,
    );

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain(
      '&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;',
    );
    expect(html).not.toContain('href="javascript');
    expect(html).toContain('Mở: javascript:alert(1)');
  });
});

describe('blocksFromLines', () => {
  it('turns links into buttons, labelled lines into facts and the rest into paragraphs', () => {
    expect(
      blocksFromLines([
        'Đơn đặt phòng SR-1 đã được thanh toán và xác nhận.',
        '',
        'Khách sạn: Riverside',
        'Nhận phòng: 20/11/2026 – Trả phòng: 22/11/2026 (2 đêm)',
        'Hủy miễn phí trước 14:00 19/11/2026; sau đó phí hủy 100% số tiền đã trả.',
        'Trả phòng sau 12:00: miễn phí 30 phút.',
        'Khách yêu cầu đổi thông tin của đơn SR-1:',
        '- Tên khách: Bình',
        '',
        'Xem đơn: https://stayreco.test/account/bookings/1',
      ]),
    ).toEqual([
      'Đơn đặt phòng SR-1 đã được thanh toán và xác nhận.',
      {
        facts: [
          ['Khách sạn', 'Riverside'],
          ['Nhận phòng', '20/11/2026 – Trả phòng: 22/11/2026 (2 đêm)'],
        ],
      },
      'Hủy miễn phí trước 14:00 19/11/2026; sau đó phí hủy 100% số tiền đã trả.',
      'Trả phòng sau 12:00: miễn phí 30 phút.',
      'Khách yêu cầu đổi thông tin của đơn SR-1:',
      { facts: [['Tên khách', 'Bình']] },
      { action: 'Xem đơn', url: 'https://stayreco.test/account/bookings/1' },
    ]);
  });
});
