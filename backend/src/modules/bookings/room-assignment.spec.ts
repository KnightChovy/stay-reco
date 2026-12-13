import { Prisma } from '../../generated/prisma/client';
import { assignRooms, upgradesOf, upgradesWhenShort } from './room-assignment';

const type = (roomTypeId: string, price: number | null, occupancy = 2) => ({
  roomTypeId,
  maxOccupancy: occupancy,
  basePrice: price === null ? null : new Prisma.Decimal(price),
});

describe('upgradesOf', () => {
  const types = [
    type('std', 800_000),
    type('twin', 800_000),
    type('dlx', 1_000_000),
    type('family', 1_200_000, 4),
    type('small-suite', 1_500_000, 1),
    type('draft', null),
  ];

  it('offers the types with a base price and occupancy not below the booked one', () => {
    const ups = upgradesOf(['std', 'dlx', 'family'], types);
    expect([...ups.get('std')!].sort()).toEqual(['dlx', 'family', 'twin']);
    expect([...ups.get('dlx')!]).toEqual(['family']);
    // Nothing costs as much and fits four.
    expect([...ups.get('family')!]).toEqual([]);
  });

  it('never upgrades from or to a type without a base price', () => {
    expect([...upgradesOf(['draft'], types).get('draft')!]).toEqual([]);
    expect(upgradesOf(['std'], types).get('std')!.has('draft')).toBe(false);
  });
});

describe('assignRooms', () => {
  const ups = upgradesOf(
    ['std', 'dlx'],
    [type('std', 800_000), type('dlx', 1_000_000), type('suite', 2_000_000)],
  );
  const room = (id: string, roomTypeId: string) => ({ id, roomTypeId });

  it('gives each item its own type first', () => {
    const items = [
      { roomTypeId: 'std', numRooms: 1 },
      { roomTypeId: 'dlx', numRooms: 1 },
    ];
    const got = assignRooms(items, [room('d1', 'dlx'), room('s1', 'std')], ups);
    expect(got).toEqual(
      new Map([
        ['d1', 1],
        ['s1', 0],
      ]),
    );
  });

  it('fills what is missing with upgrades, wherever they fit', () => {
    const items = [
      { roomTypeId: 'std', numRooms: 1 },
      { roomTypeId: 'dlx', numRooms: 1 },
    ];
    // Two Deluxe rooms: one is the Deluxe, the other the Standard's upgrade.
    expect(
      assignRooms(items, [room('d1', 'dlx'), room('d2', 'dlx')], ups),
    ).toEqual(
      new Map([
        ['d1', 1],
        ['d2', 0],
      ]),
    );
    // A Suite for each, whichever goes where.
    const suites = assignRooms(
      items,
      [room('x1', 'suite'), room('x2', 'suite')],
      ups,
    )!;
    expect([...suites.keys()].sort()).toEqual(['x1', 'x2']);
    expect([...suites.values()].sort()).toEqual([0, 1]);
  });

  it('refuses a downgrade, a room too many or too few', () => {
    const items = [{ roomTypeId: 'dlx', numRooms: 1 }];
    expect(assignRooms(items, [room('s1', 'std')], ups)).toBeNull();
    expect(
      assignRooms(items, [room('d1', 'dlx'), room('d2', 'dlx')], ups),
    ).toBeNull();
    expect(assignRooms(items, [], ups)).toBeNull();
    // Two Standard rooms cannot cover a Standard and a Deluxe.
    expect(
      assignRooms(
        [
          { roomTypeId: 'std', numRooms: 1 },
          { roomTypeId: 'dlx', numRooms: 1 },
        ],
        [room('s1', 'std'), room('s2', 'std')],
        ups,
      ),
    ).toBeNull();
  });
});

describe('upgradesWhenShort', () => {
  const ups = new Map([
    ['std', new Set(['dlx', 'family'])],
    ['dlx', new Set(['family'])],
  ]);
  const items = [
    { roomTypeId: 'std', numRooms: 2 },
    { roomTypeId: 'dlx', numRooms: 1 },
  ];

  it('keeps the upgrades of a booked type short of rooms only', () => {
    const kept = upgradesWhenShort(ups, items, [
      { roomTypeId: 'std' },
      { roomTypeId: 'dlx' },
    ]);
    expect([...kept.get('std')!].sort()).toEqual(['dlx', 'family']);
    expect([...kept.get('dlx')!]).toEqual([]);
  });

  it('offers no upgrade while every booked type has its rooms', () => {
    const kept = upgradesWhenShort(ups, items, [
      { roomTypeId: 'std' },
      { roomTypeId: 'std' },
      { roomTypeId: 'dlx' },
    ]);
    expect([...kept.values()].every((s) => s.size === 0)).toBe(true);
  });
});
