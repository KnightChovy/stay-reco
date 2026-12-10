import { ConfigService } from '@nestjs/config';
import type {
  BookingStatus,
  HotelRevenue,
  PaymentStatus,
  RevenueLine,
  RevenueTotals,
} from '@stayreco/shared';
import ExcelJS from 'exceljs';
import { addDays, vietnamDateTime } from '../src/common/http/calendar-date';
import { NoShowService } from '../src/modules/bookings/no-show.service';
import { SettlementService } from '../src/modules/bookings/settlement.service';
import { PaymentConfirmationService } from '../src/modules/payments/payment-confirmation.service';
import { createTestApp } from './helpers';

/**
 * The revenue statement (docs/api/partner-dashboard.md §4.9). Bookings, ledger rows and audit rows are written
 * directly with the keys the real flows use, at fixed instants, so the figures do not depend on the clock.
 */
describe('Revenue statement (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let king: string;
  let customerId: string;
  let holdDays: number;
  let seq = 0;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const date = (d: string) => new Date(`${d}T00:00:00Z`);
  const NOV = 'from=2026-11-01&to=2026-11-30';

  const hotel = async (email: string) => {
    const partner = await t.signIn('HOTEL_PARTNER', email);
    const res = await t
      .api()
      .post('/api/v1/hotels')
      .set(auth(partner.token))
      .send({
        name: 'Riverside',
        address: '1 Bạch Đằng',
        city: 'Đà Nẵng',
        email: 'contact@hotel.test',
        checkInTime: '14:00',
      })
      .expect(201);
    const hotelId = res.body.data.id as string;
    const rt = await t
      .api()
      .post(`/api/v1/hotels/${hotelId}/room-types`)
      .set(auth(partner.token))
      .send({
        name: 'Deluxe Lake View',
        maxOccupancy: 2,
        areaSqm: 30,
        basePrice: 1000000,
        beds: [{ bedTypeId: king, quantity: 1 }],
      })
      .expect(201);
    await t.prisma.hotel.update({
      where: { hotelId },
      data: { status: 'ACTIVE' },
    });
    const wallet = await t.prisma.wallet.create({
      data: { ownerType: 'HOTEL', hotelId },
    });
    return {
      ...partner,
      hotelId,
      roomTypeId: rt.body.data.id as string,
      walletId: wallet.walletId,
    };
  };
  type Hotel = Awaited<ReturnType<typeof hotel>>;

  const ledger = (
    h: Hotel,
    bookingId: string | null,
    type:
      | 'BOOKING_PAYMENT'
      | 'COMMISSION'
      | 'REFUND'
      | 'SETTLEMENT'
      | 'PAYOUT'
      | 'ADJUSTMENT',
    amount: number,
    at: string,
    key = `test:${++seq}`,
  ) =>
    t.prisma.walletTransaction.create({
      data: {
        walletId: h.walletId,
        bookingId,
        type,
        amount,
        balanceAfter: 0,
        idempotencyKey: key,
        createdAt: new Date(at),
      },
    });

  /**
   * A paid booking written directly: `prices` per night (1 room), `addOn` prepaid with the stay, `discount` and
   * `points` taken off the rooms. The payment goes into the hotel wallet at `paidAt`.
   */
  const book = async (
    h: Hotel,
    o: {
      checkIn: string;
      prices: number[];
      status: BookingStatus;
      paidAt: string;
      paymentStatus?: PaymentStatus;
      addOn?: number;
      deskAddOn?: number;
      promotionId?: string;
      discount?: number;
      points?: number;
      cancelledAt?: string;
      rate?: number;
    },
  ) => {
    const rooms = o.prices.reduce((s, p) => s + p, 0);
    const subtotal = rooms + (o.addOn ?? 0);
    const deducted = (o.discount ?? 0) + (o.points ?? 0);
    const total = subtotal - deducted;
    const booking = await t.prisma.booking.create({
      data: {
        customerId,
        hotelId: h.hotelId,
        promotionId: o.promotionId ?? null,
        checkInDate: date(o.checkIn),
        checkOutDate: date(addDays(o.checkIn, o.prices.length)),
        numGuests: 2,
        items: {
          create: {
            roomTypeId: h.roomTypeId,
            numRooms: 1,
            nightlyPrices: o.prices.map((price, i) => ({
              date: addDays(o.checkIn, i),
              price,
            })),
            subtotal: rooms,
          },
        },
        totalAmount: total,
        status: o.status,
        guestName: `Nguyễn Văn ${String.fromCharCode(65 + (seq % 26))}${++seq}`,
        contactPhone: '0905123456',
        cancelFeePercent: 30,
        commissionRate: o.rate ?? 10,
        cancelledAt: o.cancelledAt ? new Date(o.cancelledAt) : null,
        createdAt: new Date('2026-10-01T03:00:00Z'),
        invoice: {
          create: {
            invoiceNumber: `SR-REV-${String(seq).padStart(4, '0')}`,
            subtotal,
            taxAmount: 0,
            discountAmount: deducted,
            totalAmount: total,
            paymentMethod: 'SEPAY',
            paymentStatus: o.paymentStatus ?? 'PAID',
            paidAt: new Date(o.paidAt),
          },
        },
      },
      include: { invoice: true },
    });
    const addOn = async (amount: number, payment: 'PREPAID' | 'FRONT_DESK') => {
      const hotelAddOn = await t.prisma.hotelAddOn.create({
        data: {
          hotelId: h.hotelId,
          name: payment === 'PREPAID' ? 'Bữa sáng' : 'Giặt ủi',
          price: amount,
          timing: 'DURING_STAY',
          prebookable: payment === 'PREPAID',
        },
      });
      await t.prisma.bookingAddOn.create({
        data: {
          bookingId: booking.bookingId,
          hotelAddOnId: hotelAddOn.hotelAddOnId,
          name: hotelAddOn.name,
          unitPrice: amount,
          quantity: 1,
          amount,
          payment,
        },
      });
    };
    if (o.addOn) await addOn(o.addOn, 'PREPAID');
    if (o.deskAddOn) await addOn(o.deskAddOn, 'FRONT_DESK');
    if (o.discount) {
      await t.prisma.auditLog.create({
        data: {
          action: 'BOOKING_DISCOUNT_APPLIED',
          customerId,
          newValue: JSON.stringify({
            bookingId: booking.bookingId,
            kind: 'PROMOTION',
            amount: o.discount,
          }),
        },
      });
    }
    await ledger(
      h,
      booking.bookingId,
      'BOOKING_PAYMENT',
      total,
      o.paidAt,
      `payment:${booking.bookingId}`,
    );
    return { id: booking.bookingId, code: booking.invoice!.invoiceNumber };
  };
  type Booked = Awaited<ReturnType<typeof book>>;

  const commission = (h: Hotel, b: Booked, amount: number, at: string) =>
    ledger(h, b.id, 'COMMISSION', -amount, at, `commission:${b.id}:hotel`);

  const checkedOut = (b: Booked, at: string, lateFee?: number) =>
    t.prisma.auditLog.create({
      data: {
        action: 'BOOKING_CHECKED_OUT',
        entityType: 'booking',
        entityId: b.id,
        createdAt: new Date(at),
        newValue: JSON.stringify(
          lateFee
            ? {
                lateFee: {
                  minutesLate: 120,
                  computedFee: 300000,
                  fee: lateFee,
                },
              }
            : {},
        ),
      },
    });

  const settle = (h: Hotel, b: Booked, net: number, at: string) =>
    Promise.all([
      ledger(h, b.id, 'SETTLEMENT', -net, at, `settlement:${b.id}:pending`),
      ledger(h, b.id, 'SETTLEMENT', net, at, `settlement:${b.id}:available`),
    ]);

  /** A dispute decided for the customer at `at` with a refund from the hotel wallet, or still open. */
  const dispute = async (
    h: Hotel,
    b: Booked,
    o: { refund?: number; at?: string; outcome?: 'STAYED' | 'TURNED_AWAY' },
  ) => {
    const row = await t.prisma.bookingDispute.create({
      data: {
        bookingId: b.id,
        reason: o.outcome ? 'WRONG_NO_SHOW' : 'OTHER',
        description: 'Phòng không như mô tả',
        status: o.at ? 'RESOLVED_FOR_CUSTOMER' : 'OPEN',
        refundAmount: o.refund ?? null,
        outcome: o.outcome ?? null,
        resolvedAt: o.at ? new Date(o.at) : null,
      },
    });
    if (o.refund && o.at) {
      await ledger(
        h,
        b.id,
        'REFUND',
        -o.refund,
        o.at,
        `dispute:${row.disputeId}:hotel:pending`,
      );
    }
    return row.disputeId;
  };

  const promotion = (hotelId: string | null, percent: number) =>
    t.prisma.promotion.create({
      data: {
        hotelId,
        name: hotelId ? 'Ưu đãi khách sạn' : 'Chào mừng StayReco',
        discountType: 'PERCENTAGE',
        discountValue: percent,
      },
    });

  const revenue = async (h: Hotel, query = NOV) =>
    (
      await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/revenue?${query}`)
        .set(auth(h.token))
        .expect(200)
    ).body.data as HotelRevenue;

  const lines = async (h: Hotel, query = NOV) => {
    const res = await t
      .api()
      .get(`/api/v1/hotels/${h.hotelId}/revenue/bookings?${query}`)
      .set(auth(h.token))
      .expect(200);
    return {
      items: res.body.data as RevenueLine[],
      meta: res.body.meta as {
        total: number;
        totalPages: number;
        totals: RevenueTotals;
      },
    };
  };
  const lineOf = (ls: RevenueLine[], b: Booked, type?: string) =>
    ls.find(
      (l) => l.booking.id === b.id && (!type || l.recognitionType === type),
    )!;

  beforeAll(async () => {
    t = await createTestApp();
    holdDays = t.app.get(ConfigService).get<number>('WALLET_HOLD_DAYS') ?? 1;
    await t.prisma.$executeRawUnsafe(
      'TRUNCATE TABLE amenity, bed_type RESTART IDENTITY CASCADE',
    );
    king = (
      await t.prisma.bedType.create({
        data: { name: 'Giường King', capacity: 2 },
      })
    ).bedTypeId;
  });

  beforeEach(async () => {
    await t.reset();
    customerId = (await t.signIn('CUSTOMER', 'guest@mail.test')).id;
  });

  afterAll(async () => {
    await t.app.close();
  });

  it('builds one stay line from room revenue down to the net, matching the ledger', async () => {
    const h = await hotel('owner@hotel.test');
    const ownPromo = await promotion(h.hotelId, 10);
    // 2 nights × 1,500,000 + breakfast 400,000; 10% off the rooms, 50,000 of points: the customer pays 3,050,000.
    const b = await book(h, {
      checkIn: '2026-11-20',
      prices: [1500000, 1500000],
      status: 'COMPLETED',
      paidAt: '2026-11-10T03:00:00Z',
      addOn: 400000,
      deskAddOn: 150000,
      promotionId: ownPromo.promotionId,
      discount: 300000,
      points: 50000,
    });
    // Commission at check-out, 12:00 on 22/11 in Vietnam; settled the next day.
    await commission(h, b, 305000, '2026-11-22T05:00:00Z');
    await checkedOut(b, '2026-11-22T05:00:00Z', 200000);
    await settle(h, b, 2745000, '2026-11-23T05:00:00Z');

    const { items } = await lines(h);
    expect(items).toEqual([
      {
        booking: { id: b.id, code: b.code, status: 'COMPLETED' },
        guestName: expect.any(String),
        roomTypes: ['Deluxe Lake View'],
        checkInDate: '2026-11-20',
        checkOutDate: '2026-11-22',
        recognitionType: 'STAY',
        recognizedOn: '2026-11-22',
        commissionRate: 10,
        roomRevenue: 3000000,
        addOnRevenue: 400000,
        grossRevenue: 3400000,
        hotelDiscount: 300000,
        platformDiscount: 0,
        pointsRedeemed: 50000,
        amountPaid: 3050000,
        refunded: 0,
        commission: 305000,
        netRevenue: 2745000,
        settlement: {
          status: 'SETTLED',
          settledAt: '2026-11-23T05:00:00.000Z',
          expectedSettledAt: null,
          disputeId: null,
        },
        adjusts: null,
        frontDesk: { lateCheckoutFee: 200000, addOns: 150000 },
      },
    ]);

    const r = await revenue(h);
    expect(r.pricesIncludeVat).toBe(true);
    expect(r.statement.netRevenue).toEqual({
      value: 2745000,
      previous: 0,
      deltaPercent: null,
    });
    expect(r.statement.effectiveCommissionRate.value).toBe(10);
    expect(r.reconciliation).toEqual({
      statementNet: 2745000,
      ledgerNet: 2745000,
      difference: 0,
    });
    expect(r.settlement.settled).toEqual({ bookings: 1, amount: 2745000 });
    expect(r.frontDesk).toEqual({
      lateCheckoutFees: { count: 1, amount: 200000 },
      addOns: { count: 1, amount: 150000 },
    });
  });

  it('recognises a stay across two months in full on its check-out, not night by night', async () => {
    const h = await hotel('owner@hotel.test');
    const b = await book(h, {
      checkIn: '2026-11-30',
      prices: [1000000, 1000000],
      status: 'COMPLETED',
      paidAt: '2026-11-20T03:00:00Z',
    });
    await commission(h, b, 200000, '2026-12-02T05:00:00Z');
    await checkedOut(b, '2026-12-02T05:00:00Z');

    expect((await lines(h)).items).toEqual([]);
    const dec = await revenue(h, 'from=2026-12-01&to=2026-12-31');
    expect(dec.statement.roomRevenue.value).toBe(2000000);
    expect(dec.statement.netRevenue.value).toBe(1800000);
    // The dashboard still spreads the nights: one of them falls in November.
    const overview = await t
      .api()
      .get(`/api/v1/hotels/${h.hotelId}/stats/overview?${NOV}`)
      .set(auth(h.token))
      .expect(200);
    expect(overview.body.data.performance.roomRevenue.value).toBe(1000000);
  });

  it('dates a recognition in Vietnam time and keeps an unsettled no-show holding', async () => {
    const h = await hotel('owner@hotel.test');
    const b = await book(h, {
      checkIn: '2026-11-15',
      prices: [1000000],
      status: 'NO_SHOW',
      paidAt: '2026-11-01T03:00:00Z',
    });
    // 00:30 on 16/11 in Vietnam.
    await commission(h, b, 100000, '2026-11-15T17:30:00Z');

    const line = lineOf((await lines(h)).items, b);
    expect(line).toMatchObject({
      recognitionType: 'NO_SHOW',
      recognizedOn: '2026-11-16',
      commission: 100000,
      netRevenue: 900000,
      settlement: {
        status: 'HOLDING',
        expectedSettledAt: new Date(
          Date.parse('2026-11-15T17:30:00Z') + holdDays * 86_400_000,
        ).toISOString(),
      },
    });
    const r = await revenue(h);
    expect(r.settlement.holding).toEqual({
      bookings: 1,
      amount: 900000,
      nextSettlementAt: line.settlement!.expectedSettledAt,
    });
  });

  it('keeps a cancellation fee from before fees paid commission without one, and leaves out a full refund', async () => {
    const h = await hotel('owner@hotel.test');
    // 30% fee on 5,000,000: 3,500,000 refunded when the partner approved.
    const fee = await book(h, {
      checkIn: '2026-12-10',
      prices: [2500000, 2500000],
      status: 'CANCELLED',
      paymentStatus: 'PARTIALLY_REFUNDED',
      paidAt: '2026-10-20T03:00:00Z',
      cancelledAt: '2026-11-05T03:00:00Z',
    });
    await ledger(
      h,
      fee.id,
      'REFUND',
      -3500000,
      '2026-11-05T03:00:00Z',
      `refund:${fee.id}:hotel`,
    );
    const full = await book(h, {
      checkIn: '2026-12-10',
      prices: [2000000],
      status: 'CANCELLED',
      paymentStatus: 'REFUNDED',
      paidAt: '2026-10-20T03:00:00Z',
      cancelledAt: '2026-11-06T03:00:00Z',
    });
    await ledger(
      h,
      full.id,
      'REFUND',
      -2000000,
      '2026-11-06T03:00:00Z',
      `refund:${full.id}:hotel`,
    );

    const { items } = await lines(h);
    expect(items).toHaveLength(1);
    expect(lineOf(items, fee)).toMatchObject({
      recognitionType: 'CANCELLATION_FEE',
      recognizedOn: '2026-11-05',
      amountPaid: 5000000,
      refunded: 3500000,
      commission: 0,
      netRevenue: 1500000,
      settlement: { status: 'HOLDING' },
    });
    const r = await revenue(h);
    expect(r.byRecognitionType).toEqual([
      {
        type: 'STAY',
        bookings: 0,
        amountPaid: 0,
        refunded: 0,
        commission: 0,
        netRevenue: 0,
      },
      {
        type: 'NO_SHOW',
        bookings: 0,
        amountPaid: 0,
        refunded: 0,
        commission: 0,
        netRevenue: 0,
      },
      {
        type: 'CANCELLATION_FEE',
        bookings: 1,
        amountPaid: 5000000,
        refunded: 3500000,
        commission: 0,
        netRevenue: 1500000,
      },
      {
        type: 'HOTEL_CANCELLED',
        bookings: 0,
        amountPaid: 0,
        refunded: 0,
        commission: 0,
        netRevenue: 0,
      },
    ]);
    expect(r.reconciliation.difference).toBe(0);
  });

  it('shows a StayReco voucher apart: the hotel nets what it would without it', async () => {
    const h = await hotel('owner@hotel.test');
    const welcome = await promotion(null, 5);
    const b = await book(h, {
      checkIn: '2026-11-10',
      prices: [2000000],
      status: 'COMPLETED',
      paidAt: '2026-11-01T03:00:00Z',
      promotionId: welcome.promotionId,
      discount: 100000,
    });
    // (1,900,000 + 100,000) × 10% − 100,000.
    await commission(h, b, 100000, '2026-11-11T05:00:00Z');
    await checkedOut(b, '2026-11-11T05:00:00Z');

    expect(lineOf((await lines(h)).items, b)).toMatchObject({
      hotelDiscount: 0,
      platformDiscount: 100000,
      amountPaid: 1900000,
      commission: 100000,
      netRevenue: 1800000,
    });
  });

  it('puts a dispute refund decided later in the period of the decision, leaving the past period as it was', async () => {
    const h = await hotel('owner@hotel.test');
    const b = await book(h, {
      checkIn: '2026-10-18',
      prices: [1000000, 1000000],
      status: 'COMPLETED',
      paidAt: '2026-10-01T03:00:00Z',
    });
    await commission(h, b, 200000, '2026-10-20T05:00:00Z');
    await checkedOut(b, '2026-10-20T05:00:00Z');
    await settle(h, b, 1800000, '2026-10-21T05:00:00Z');
    const disputeId = await dispute(h, b, {
      refund: 400000,
      at: '2026-11-08T03:00:00Z',
    });

    const oct = 'from=2026-10-01&to=2026-10-31';
    expect((await lines(h, oct)).items).toEqual([
      expect.objectContaining({
        recognitionType: 'STAY',
        refunded: 0,
        netRevenue: 1800000,
      }),
    ]);
    expect((await lines(h)).items).toEqual([
      expect.objectContaining({
        recognitionType: 'ADJUSTMENT',
        recognizedOn: '2026-11-08',
        amountPaid: 0,
        commission: 0,
        refunded: 400000,
        netRevenue: -400000,
        settlement: null,
        adjusts: {
          recognitionType: 'STAY',
          recognizedOn: '2026-10-20',
          disputeId,
        },
      }),
    ]);
    const r = await revenue(h);
    expect(r.statement.adjustments.value).toBe(-400000);
    expect(r.statement.netRevenue).toEqual({
      value: -400000,
      previous: 1800000,
      deltaPercent: -122.2,
    });
    expect(r.reconciliation.difference).toBe(0);
    expect(r.byRecognitionType.every((x) => x.bookings === 0)).toBe(true);
  });

  it('keeps a no-show the guest was turned away from as a no-show, with the refund as an adjustment', async () => {
    const h = await hotel('owner@hotel.test');
    const b = await book(h, {
      checkIn: '2026-11-11',
      prices: [1000000],
      status: 'CANCELLED',
      paymentStatus: 'REFUNDED',
      paidAt: '2026-11-01T03:00:00Z',
      cancelledAt: '2026-11-14T03:00:00Z',
    });
    await commission(h, b, 100000, '2026-11-12T03:00:00Z');
    await dispute(h, b, {
      refund: 1000000,
      at: '2026-11-14T03:00:00Z',
      outcome: 'TURNED_AWAY',
    });

    const { items } = await lines(h);
    expect(lineOf(items, b, 'NO_SHOW')).toMatchObject({
      recognizedOn: '2026-11-12',
      commission: 100000,
      netRevenue: 900000,
      // The ledger holds −100,000 for it: the job never settles it.
      settlement: null,
    });
    expect(lineOf(items, b, 'ADJUSTMENT')).toMatchObject({
      recognizedOn: '2026-11-14',
      netRevenue: -1000000,
    });
    const r = await revenue(h);
    expect(r.settlement.nothingToSettle).toEqual({
      bookings: 1,
      amount: 900000,
    });
    expect(r.statement.netRevenue.value).toBe(-100000);
    expect(r.reconciliation.difference).toBe(0);
  });

  it('counts a dispute decided during the stay in the recognition, and holds an open one', async () => {
    const h = await hotel('owner@hotel.test');
    const during = await book(h, {
      checkIn: '2026-11-17',
      prices: [1000000, 1000000, 1000000],
      status: 'COMPLETED',
      paymentStatus: 'PARTIALLY_REFUNDED',
      paidAt: '2026-11-01T03:00:00Z',
    });
    await dispute(h, during, { refund: 200000, at: '2026-11-18T03:00:00Z' });
    await commission(h, during, 300000, '2026-11-20T05:00:00Z');
    await checkedOut(during, '2026-11-20T05:00:00Z');

    const open = await book(h, {
      checkIn: '2026-11-24',
      prices: [1000000],
      status: 'COMPLETED',
      paidAt: '2026-11-01T03:00:00Z',
    });
    await commission(h, open, 100000, '2026-11-25T05:00:00Z');
    await checkedOut(open, '2026-11-25T05:00:00Z');
    const openId = await dispute(h, open, {});

    const { items } = await lines(h);
    expect(items).toHaveLength(2);
    expect(lineOf(items, during)).toMatchObject({
      recognitionType: 'STAY',
      refunded: 200000,
      netRevenue: 2500000,
    });
    expect(lineOf(items, open).settlement).toEqual({
      status: 'DISPUTE_HOLD',
      settledAt: null,
      expectedSettledAt: null,
      disputeId: openId,
    });
    const r = await revenue(h);
    expect(r.settlement.disputeHold).toEqual({ bookings: 1, amount: 900000 });
    expect(r.reconciliation.difference).toBe(0);
  });

  it('lists paid bookings to come with their expected commission and pending refunds', async () => {
    const h = await hotel('owner@hotel.test');
    await book(h, {
      checkIn: '2026-12-20',
      prices: [1000000, 1000000],
      status: 'CONFIRMED',
      paidAt: '2026-11-01T03:00:00Z',
    });
    const asking = await book(h, {
      checkIn: '2026-12-22',
      prices: [2000000],
      status: 'CONFIRMED',
      paymentStatus: 'REFUND_PENDING',
      paidAt: '2026-11-01T03:00:00Z',
    });
    await t.prisma.auditLog.create({
      data: {
        action: 'BOOKING_CANCEL_REQUESTED',
        entityType: 'booking',
        entityId: asking.id,
        newValue: JSON.stringify({
          paid: 2000000,
          fee: 600000,
          refund: 1400000,
        }),
      },
    });

    const r = await revenue(h);
    expect(r.upcoming).toEqual({
      bookings: 2,
      amountPaid: 4000000,
      refunded: 0,
      expectedCommission: 400000,
      expectedNetRevenue: 3600000,
      refundPending: { bookings: 1, amount: 1400000 },
    });
    const upcoming = await lines(h, 'scope=UPCOMING');
    expect(upcoming.items.map((l) => l.checkInDate)).toEqual([
      '2026-12-20',
      '2026-12-22',
    ]);
    expect(upcoming.items[0]).toMatchObject({
      recognitionType: null,
      recognizedOn: null,
      commission: 200000,
      netRevenue: 1800000,
      settlement: null,
    });
  });

  it('ignores withdrawals and their returns', async () => {
    const h = await hotel('owner@hotel.test');
    const b = await book(h, {
      checkIn: '2026-11-03',
      prices: [1000000],
      status: 'COMPLETED',
      paidAt: '2026-11-01T03:00:00Z',
    });
    await commission(h, b, 100000, '2026-11-04T05:00:00Z');
    await checkedOut(b, '2026-11-04T05:00:00Z');
    await ledger(
      h,
      null,
      'PAYOUT',
      -500000,
      '2026-11-10T03:00:00Z',
      'payout:p1:reserve',
    );
    await ledger(
      h,
      null,
      'ADJUSTMENT',
      500000,
      '2026-11-11T03:00:00Z',
      'payout:p1:return',
    );

    const r = await revenue(h);
    expect(r.statement.netRevenue.value).toBe(900000);
    expect(r.reconciliation.difference).toBe(0);
  });

  it('filters, sorts, pages and totals the lines over every match', async () => {
    const h = await hotel('owner@hotel.test');
    const made: Booked[] = [];
    for (const [i, price] of [1000000, 3000000, 2000000].entries()) {
      const b = await book(h, {
        checkIn: `2026-11-0${i + 1}`,
        prices: [price],
        status: 'COMPLETED',
        paidAt: '2026-10-25T03:00:00Z',
      });
      await commission(h, b, price / 10, `2026-11-0${i + 2}T05:00:00Z`);
      await checkedOut(b, `2026-11-0${i + 2}T05:00:00Z`);
      made.push(b);
    }
    await settle(h, made[0], 900000, '2026-11-03T05:00:00Z');

    const byNet = await lines(h, `${NOV}&sort=netRevenue-desc&pageSize=2`);
    expect(byNet.items.map((l) => l.booking.id)).toEqual([
      made[1].id,
      made[2].id,
    ]);
    expect(byNet.meta).toMatchObject({ total: 3, totalPages: 2 });
    expect(byNet.meta.totals).toMatchObject({
      lines: 3,
      amountPaid: 6000000,
      commission: 600000,
      netRevenue: 5400000,
    });

    const settled = await lines(h, `${NOV}&settlement=SETTLED`);
    expect(settled.items.map((l) => l.booking.id)).toEqual([made[0].id]);
    expect(settled.meta.totals.netRevenue).toBe(900000);

    const byDate = await lines(h);
    expect(byDate.items.map((l) => l.recognizedOn)).toEqual([
      '2026-11-04',
      '2026-11-03',
      '2026-11-02',
    ]);

    const byCode = await lines(
      h,
      `${NOV}&search=${made[2].code.toLowerCase()}`,
    );
    expect(byCode.items.map((l) => l.booking.id)).toEqual([made[2].id]);
    // A phone number, typed any way, finds the line of its booking.
    await t.prisma.booking.update({
      where: { bookingId: made[2].id },
      data: { contactPhone: '+84 933 111 222' },
    });
    const byPhone = await lines(
      h,
      `${NOV}&search=${encodeURIComponent('0933-111-222')}`,
    );
    expect(byPhone.items.map((l) => l.booking.id)).toEqual([made[2].id]);
    const byType = await lines(h, `${NOV}&recognitionType=NO_SHOW`);
    expect(byType.meta.total).toBe(0);
  });

  it('adds the statement to the Excel export', async () => {
    const h = await hotel('owner@hotel.test');
    const b = await book(h, {
      checkIn: '2026-11-03',
      prices: [1000000],
      status: 'COMPLETED',
      paidAt: '2026-11-01T03:00:00Z',
    });
    await commission(h, b, 100000, '2026-11-04T05:00:00Z');
    await checkedOut(b, '2026-11-04T05:00:00Z');

    const res = await t
      .api()
      .get(`/api/v1/hotels/${h.hotelId}/stats/export?${NOV}`)
      .set(auth(h.token))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body as ArrayBuffer);
    const statement = workbook.getWorksheet('Sao kê doanh thu')!;
    const net = statement
      .getColumn(1)
      .values.findIndex((v) => v === '= Thực nhận');
    expect(statement.getCell(net, 2).value).toBe(900000);
    const rows = workbook.getWorksheet('Dòng sao kê')!;
    expect(rows.getCell(2, 1).value).toBe(b.code);
    expect(rows.getCell(2, 18).value).toBe(900000);
  });

  it('is for the owner only: staff are refused and other partners do not see the hotel', async () => {
    const h = await hotel('owner@hotel.test');
    const staff = await t.signInStaff(h.hotelId, 'staff@hotel.test', [
      'FRONT_DESK',
      'BOOKING',
      'REFUND',
    ]);
    const other = await t.signIn('HOTEL_PARTNER', 'other@hotel.test');
    for (const path of ['revenue', 'revenue/bookings']) {
      const forbidden = await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/${path}`)
        .set(auth(staff.token))
        .expect(403);
      expect(forbidden.body.code).toBe('FORBIDDEN');
      const missing = await t
        .api()
        .get(`/api/v1/hotels/${h.hotelId}/${path}`)
        .set(auth(other.token))
        .expect(404);
      expect(missing.body.code).toBe('HOTEL_NOT_FOUND');
    }
    await t
      .api()
      .get(`/api/v1/hotels/${h.hotelId}/revenue?from=2026-11-01`)
      .set(auth(h.token))
      .expect(400);
  });

  /**
   * The same rules over the real flows: bookings paid through the payment confirmation, no-shows marked by the job,
   * disputes decided by a manager, the settlement job. Everything happens today, so the default period (month to
   * date) holds it whatever the clock says.
   */
  describe('over the real flows', () => {
    const DAY = 86_400_000;
    const day = (days: number) =>
      new Date(Date.now() + 7 * 3_600_000 + days * DAY)
        .toISOString()
        .slice(0, 10);

    /** An ACTIVE hotel with 4 rooms at 1,000,000 a night; the partner's default commission rate applies. */
    const realHotel = async () => {
      const h = await hotel('owner@hotel.test');
      await t
        .api()
        .put(`/api/v1/hotels/${h.hotelId}/room-config`)
        .set(auth(h.token))
        .send({ totalRooms: 20, basePrice: 1000000 })
        .expect(200);
      for (let r = 1; r <= 4; r++) {
        await t
          .api()
          .post(`/api/v1/hotels/${h.hotelId}/rooms`)
          .set(auth(h.token))
          .send({ roomTypeId: h.roomTypeId, roomNumber: `10${r}` })
          .expect(201);
      }
      // The flows create the hotel wallet themselves.
      await t.prisma.wallet.delete({ where: { walletId: h.walletId } });
      return h;
    };

    /** 2 nights (2,000,000) 30 days ahead, paid by transfer. */
    const paid = async (h: Hotel, token: string) => {
      const res = await t
        .api()
        .post('/api/v1/bookings')
        .set(auth(token))
        .send({
          roomTypeId: h.roomTypeId,
          checkIn: day(30),
          checkOut: day(32),
          guests: 1,
          guestName: 'Nguyễn Văn A',
          contactPhone: '0905123456',
          expectedTotal: 2000000,
        })
        .expect(201);
      const booking = res.body.data as { id: string; code: string };
      await t.app.get(PaymentConfirmationService).confirm({
        code: booking.code,
        amount: 2000000,
        transactionId: `txn-${booking.code}`,
        paidAt: new Date(),
      });
      return booking;
    };

    /**
     * Moves a stay `days` earlier, nights included. Only once every booking is made: a room freed by a move would be
     * given to the next booking, whose move would then collide.
     */
    const shift = async (bookingId: string, days: number) => {
      await t.prisma.$executeRaw`
        UPDATE booking SET check_in_date = check_in_date - ${days}::int,
          check_out_date = check_out_date - ${days}::int
        WHERE booking_id = ${bookingId}::uuid`;
      await t.prisma.$executeRaw`
        UPDATE room_calendars SET date = date - ${days}::int
        WHERE booking_id = ${bookingId}::uuid`;
    };

    it('recognises no-shows, a no-room cancellation and a later dispute, and matches the ledger', async () => {
      const h = await realHotel();
      const guest = await t.signIn('CUSTOMER', 'real@mail.test');
      const manager = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
      const rate = Number(
        (
          await t.prisma.hotelPartner.findUniqueOrThrow({
            where: { hotelPartnerId: h.id },
          })
        ).commissionRate,
      );
      const commission = (2000000 * rate) / 100;

      const settled = await paid(h, guest.token);
      const refused = await paid(h, guest.token);
      const noRoom = await paid(h, guest.token);
      // Two no-shows (they check out today), both settled by the job; one arrives today and finds no room.
      await shift(settled.id, 32);
      await shift(refused.id, 32);
      await shift(noRoom.id, 30);
      expect(
        await t.app
          .get(NoShowService)
          .markDue(vietnamDateTime(day(0), '12:00')),
      ).toBe(2);
      expect(
        await t.app
          .get(SettlementService)
          .settleDue(new Date(Date.now() + 2 * DAY)),
      ).toBe(2);

      const decide = async (
        bookingId: string,
        opened: object,
        decision: object,
      ) => {
        await t
          .api()
          .post(`/api/v1/bookings/${bookingId}/dispute`)
          .set(auth(guest.token))
          .send(opened)
          .expect(201);
        const { body } = await t
          .api()
          .get(`/api/v1/bookings/${bookingId}/dispute`)
          .set(auth(manager.token))
          .expect(200);
        await t
          .api()
          .post(`/api/v1/disputes/${body.data.id as string}/resolve`)
          .set(auth(manager.token))
          .send(decision)
          .expect(200);
      };
      // No room on arrival: 1,500,000 back, the booking is cancelled, the hotel keeps 500,000.
      await decide(
        noRoom.id,
        {
          reason: 'NO_ROOM',
          description: 'Tới khách sạn lúc 15:00, lễ tân báo hết phòng.',
        },
        {
          decision: 'CUSTOMER',
          refundAmount: 1500000,
          note: 'Khách sạn bán trùng phòng.',
        },
      );
      // A no-show the guest was turned away from, decided after its commission.
      await decide(
        refused.id,
        { reason: 'WRONG_NO_SHOW', description: 'Tôi đã tới khách sạn.' },
        {
          decision: 'CUSTOMER',
          outcome: 'TURNED_AWAY',
          refundAmount: 2000000,
          note: 'Khách sạn đã bán phòng cho người khác.',
        },
      );

      const { items } = await lines(h, '');
      const of = (b: { id: string }, type: string) =>
        items.find((l) => l.booking.id === b.id && l.recognitionType === type);
      expect(of(settled, 'NO_SHOW')).toMatchObject({
        commission,
        netRevenue: 2000000 - commission,
        settlement: { status: 'SETTLED' },
      });
      // What the refund left the hotel pays commission like any cancellation fee.
      const feeCommission = (500000 * rate) / 100;
      expect(of(noRoom, 'CANCELLATION_FEE')).toMatchObject({
        booking: { status: 'CANCELLED' },
        amountPaid: 2000000,
        refunded: 1500000,
        commission: feeCommission,
        netRevenue: 500000 - feeCommission,
        settlement: { status: 'HOLDING' },
      });
      // The no-room refund is the cancellation itself, not an adjustment of it.
      expect(of(noRoom, 'ADJUSTMENT')).toBeUndefined();
      expect(of(refused, 'NO_SHOW')).toMatchObject({
        booking: { status: 'CANCELLED' },
        netRevenue: 2000000 - commission,
        settlement: { status: 'SETTLED' },
      });
      expect(of(refused, 'ADJUSTMENT')).toMatchObject({ netRevenue: -2000000 });
      expect(items).toHaveLength(4);

      const r = await revenue(h, '');
      expect(r.reconciliation.difference).toBe(0);
      expect(r.statement.netRevenue.value).toBe(
        2 * (2000000 - commission) + 500000 - feeCommission - 2000000,
      );
    });

    it('charges commission on the fees cancellations leave, and rates it on what the hotel kept', async () => {
      const h = await realHotel();
      const guest = await t.signIn('CUSTOMER', 'real@mail.test');
      const manager = await t.signIn('PLATFORM_MANAGER', 'pm@stayreco.test');
      const policy = (feePercent: number) =>
        t
          .api()
          .patch(`/api/v1/hotels/${h.hotelId}/cancellation-policy`)
          .set(auth(h.token))
          .send({ freeCancellationDays: null, feePercent })
          .expect(200);
      const cancel = (id: string) =>
        t
          .api()
          .post(`/api/v1/bookings/${id}/cancel`)
          .set(auth(guest.token))
          .send({ reason: 'Plans changed' })
          .expect(200);

      // A 30 % fee, approved by the partner: 1,400,000 back, 600,000 kept.
      await policy(30);
      const partial = await paid(h, guest.token);
      // A 100 % fee: cancelled at once, all 2,000,000 kept.
      await policy(100);
      const whole = await paid(h, guest.token);
      await cancel(partial.id);
      await t
        .api()
        .post(`/api/v1/bookings/${partial.id}/approve-refund`)
        .set(auth(h.token))
        .send({})
        .expect(200);
      await cancel(whole.id);

      // 8 % of what each kept, as a hotel / platform pair with the keys of a stay's commission.
      const rows = await t.prisma.walletTransaction.findMany({
        where: { type: 'COMMISSION' },
        select: { amount: true, idempotencyKey: true },
      });
      expect(
        Object.fromEntries(
          rows.map((w) => [w.idempotencyKey, w.amount.toNumber()]),
        ),
      ).toEqual({
        [`commission:${partial.id}:hotel`]: -48000,
        [`commission:${partial.id}:platform`]: 48000,
        [`commission:${whole.id}:hotel`]: -160000,
        [`commission:${whole.id}:platform`]: 160000,
      });

      const { items } = await lines(h, '');
      const of = (b: { id: string }) =>
        items.find((l) => l.booking.id === b.id);
      expect(of(partial)).toMatchObject({
        recognitionType: 'CANCELLATION_FEE',
        amountPaid: 2000000,
        refunded: 1400000,
        commission: 48000,
        netRevenue: 552000,
        settlement: { status: 'HOLDING' },
      });
      expect(of(whole)).toMatchObject({
        recognitionType: 'CANCELLATION_FEE',
        refunded: 0,
        commission: 160000,
        netRevenue: 1840000,
      });
      const r = await revenue(h, '');
      // 208,000 on the 2,600,000 kept: 8 %, not 5.2 % of the 4,000,000 paid.
      expect(r.statement.effectiveCommissionRate.value).toBe(8);
      expect(r.reconciliation.difference).toBe(0);

      // The settlement moves what is left after the commission.
      expect(
        await t.app
          .get(SettlementService)
          .settleDue(new Date(Date.now() + 2 * DAY)),
      ).toBe(2);
      const wallet = await t.prisma.wallet.findUniqueOrThrow({
        where: { hotelId: h.hotelId },
      });
      expect(wallet.balancePending.toNumber()).toBe(0);
      expect(wallet.balanceAvailable.toNumber()).toBe(552000 + 1840000);

      // The platform lists them as charged today, when the cancellations kept the fees (not on the stays' dates a
      // month ahead), with what went back to the guest.
      const { body } = await t
        .api()
        .get(
          `/api/v1/platform/commissions?from=${day(0)}&to=${day(0)}&status=CHARGED`,
        )
        .set(auth(manager.token))
        .expect(200);
      expect(body.data).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            booking: expect.objectContaining({
              id: partial.id,
              status: 'CANCELLED',
            }),
            total: 2000000,
            refunded: 1400000,
            amount: 48000,
            status: 'CHARGED',
          }),
          expect.objectContaining({
            booking: expect.objectContaining({
              id: whole.id,
              status: 'CANCELLED',
            }),
            refunded: 0,
            amount: 160000,
          }),
        ]),
      );
      expect(body.data).toHaveLength(2);
    });
  });
});
