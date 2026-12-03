import { pushBody } from './push.service';

describe('pushBody', () => {
  it('keeps only the first sentence', () => {
    expect(
      pushBody(
        'Đơn đặt phòng SR-261031-1234 đã được hủy. Số tiền hoàn: 1.000.000 ₫ (phí hủy 0 ₫).',
      ),
    ).toBe('Đơn đặt phòng SR-261031-1234 đã được hủy.');
  });

  it('does not split amounts or ratings', () => {
    expect(pushBody('Đánh giá 4.5★, hoàn 1.000.000 ₫')).toBe(
      'Đánh giá 4.5★, hoàn 1.000.000 ₫',
    );
  });

  it('cuts a long first sentence', () => {
    const body = pushBody('a'.repeat(300));
    expect(body).toHaveLength(120);
    expect(body.endsWith('…')).toBe(true);
  });
});
