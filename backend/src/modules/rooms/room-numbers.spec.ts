import { expandRoomNumbers, ROOMS_BULK_MAX } from '@stayreco/shared';

describe('expandRoomNumbers', () => {
  it('expands ranges and keeps single numbers as written', () => {
    expect(expandRoomNumbers('101-103, 105; B2\n201 - 202').numbers).toEqual([
      '101',
      '102',
      '103',
      '105',
      'B2',
      '201',
      '202',
    ]);
  });

  it('keeps a prefix and, after a leading 0, the width', () => {
    expect(expandRoomNumbers('A08-A11').numbers).toEqual([
      'A08',
      'A09',
      'A10',
      'A11',
    ]);
    expect(expandRoomNumbers('8-10').numbers).toEqual(['8', '9', '10']);
    expect(expandRoomNumbers('a1-3').numbers).toEqual(['a1', 'a2', 'a3']);
  });

  it('takes a number with a hyphen that is not a range as one room', () => {
    expect(expandRoomNumbers('B-12, VIP-1').numbers).toEqual(['B-12', 'VIP-1']);
  });

  it('says what is wrong', () => {
    expect(expandRoomNumbers('120-101').problem).toContain('goes down');
    expect(expandRoomNumbers('A1-B5').problem).toContain('same prefix');
    expect(expandRoomNumbers(' , ; ').problem).toContain('at least one');
    expect(expandRoomNumbers('101, 102, 101a, 101A').problem).toBe(
      'written twice: 101A',
    );
    expect(expandRoomNumbers('1-100, 100').problem).toBe('written twice: 100');
    expect(expandRoomNumbers(`1-${ROOMS_BULK_MAX + 1}`).problem).toContain(
      `at most ${ROOMS_BULK_MAX}`,
    );
    expect(expandRoomNumbers(`1-${ROOMS_BULK_MAX}`).problem).toBeUndefined();
    expect(expandRoomNumbers('x'.repeat(21)).problem).toContain('20');
  });
});
