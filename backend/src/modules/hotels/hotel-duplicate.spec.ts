import { addressKey, placeKey } from './hotel-duplicate';

describe('addressKey', () => {
  it('compares address and city only', () => {
    expect(addressKey({ address: '12, bach dang', city: 'DA NANG' })).toBe(
      addressKey({ address: '12 Bạch Đằng', city: 'Đà Nẵng' }),
    );
  });
});

describe('placeKey', () => {
  const place = {
    name: 'Khách sạn Sông Hàn',
    address: '12 Bạch Đằng',
    city: 'Đà Nẵng',
  };

  it('ignores case, accents, đ, punctuation and spacing', () => {
    expect(
      placeKey({
        name: '  KHACH SAN song   han ',
        address: '12, Bach Dang.',
        city: 'da nang',
      }),
    ).toBe(placeKey(place));
  });

  it('keeps the fields apart and tells different places apart', () => {
    expect(placeKey(place)).toBe('khach san song han|12 bach dang|da nang');
    expect(placeKey({ ...place, address: '14 Bạch Đằng' })).not.toBe(
      placeKey(place),
    );
    expect(placeKey({ ...place, city: 'Hà Nội' })).not.toBe(placeKey(place));
  });
});
