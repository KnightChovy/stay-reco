import { BookingMailer } from '../src/modules/bookings/booking-mailer';
import { HoldExpiryService } from '../src/modules/bookings/hold-expiry.service';
import { PaymentConfirmationService } from '../src/modules/payments/payment-confirmation.service';
import { PlatformStatsService } from '../src/modules/platform/platform-stats.service';
import { createTestApp } from './helpers';

describe('Payment confirmation (e2e)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let payments: PaymentConfirmationService;
  let king: string;
  let seq = 0;

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const day = (days: number) =>
    new Date(Date.now() + 7 * 3_600_000 + days * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const checkIn = day(30);
  const checkOut = day(32);

  /** An ACTIVE hotel with one room type priced 1,000,000 a night and 2 rooms. */
  const hotel = async () => {
    const partner = await t.signIn('HOTEL_PARTNER', `p${++seq}@hotel.test`);
    const res = await t
      .api()
      .post('/api/v1/hotels')
      .set(auth(partner.token))
      .send({
        name: `Hotel ${seq}`,
        address: '1 Bạch Đằng',
        city: 'Đà Nẵng',
        email: `contact${seq}@hotel.test`,
      })
      .expect(201);
    const hotelId = res.body.data.id as string;
    await t
      .api()
      .put(`/api/v1/hotels/${hotelId}/room-config`)
      .set(auth(partner.token))
      .send({ totalRooms: 20, basePrice: 1000000 })
      .expect(200);
    const rt = await t
      .api()
      .post(`/api/v1/hotels/${hotelId}/room-types`)
      .set(auth(partner.token))
      .send({
        name: 'Deluxe',
        maxOccupancy: 2,
        areaSqm: 30,
        basePrice: 1000000,
        beds: [{ bedTypeId: king, quantity: 1 }],
      })
      .expect(201);
    const roomTypeId = rt.body.data.id as string;
    for (const roomNumber of ['101', '102']) {
      await t
        .api()
        .post(`/api/v1/hotels/${hotelId}/rooms`)
        .set(auth(partner.token))
        .send({ roomTypeId, roomNumber })
        .expect(201);
    }
    await t.prisma.hotel.update({
      where: { hotelId },
      data: { status: 'ACTIVE' },
    });
    return { ...partner, hotelId, roomTypeId };
  };

  /** A PENDING booking of one room for 2 nights (total 2,000,000). */
  const book = async (token: string, roomTypeId: string) =>
    (
      await t
        .api()
        .post('/api/v1/bookings')
        .set(auth(token))
        .send({
          roomTypeId,
          checkIn,
          checkOut,
          guests: 1,
          guestName: 'Nguyễn Văn A',
          contactPhone: '0905123456',
          expectedTotal: 2000000,
        })
        .expect(201)
    ).body.data as { id: string; code: string };

  const notice = (code: string, overrides: Record<string, unknown> = {}) => ({
    code,
    amount: 2000000,
    transactionId: 'txn-1',
    paidAt: new Date(),
    ...overrides,
  });

  const hotelWallet = (hotelId: string) =>
    t.prisma.wallet.findUnique({
      where: { hotelId },
      include: { walletTransactions: { orderBy: { createdAt: 'asc' } } },
    });

  beforeAll(async () => {
    t = await createTestApp();
    payments = t.app.get(PaymentConfirmationService);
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
  });

  afterAll(async () => {
    await t.app.close();
  });

  describe('POST /dev/bookings/:id/simulate-payment', () => {
    it('confirms the booking, books the nights and credits the hotel wallet', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await book(customer.token, h.roomTypeId);

      const res = await t
        .api()
        .post(`/api/v1/dev/bookings/${booking.id}/simulate-payment`)
        .set(auth(customer.token))
        .expect(200);
      expect(res.body.data).toMatchObject({
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        holdExpiresAt: null,
        payment: null,
      });
      expect(res.body.data.paidAt).toEqual(expect.any(String));
      expect(
        (res.body.data.timeline as { event: string }[]).map((e) => e.event),
      ).toEqual(['CREATED', 'PAID']);

      const nights = await t.prisma.roomCalendars.findMany({
        where: { bookingId: booking.id },
      });
      expect(nights.map((n) => [n.status, n.holdExpiresAt])).toEqual([
        ['BOOKED', null],
        ['BOOKED', null],
      ]);

      const wallet = await hotelWallet(h.hotelId);
      expect(wallet).toMatchObject({ ownerType: 'HOTEL' });
      expect(wallet!.balancePending.toNumber()).toBe(2000000);
      expect(wallet!.balanceAvailable.toNumber()).toBe(0);
      expect(wallet!.walletTransactions).toEqual([
        expect.objectContaining({
          type: 'BOOKING_PAYMENT',
          bookingId: booking.id,
          idempotencyKey: expect.stringMatching(/^sepay:sim-/),
        }),
      ]);
      expect(wallet!.walletTransactions[0].amount.toNumber()).toBe(2000000);
      expect(wallet!.walletTransactions[0].balanceAfter.toNumber()).toBe(
        2000000,
      );

      // Paying again is refused; another customer cannot see the booking.
      const again = await t
        .api()
        .post(`/api/v1/dev/bookings/${booking.id}/simulate-payment`)
        .set(auth(customer.token))
        .expect(409);
      expect(again.body.code).toBe('BOOKING_STATUS_CONFLICT');
      const stranger = await t.signIn('CUSTOMER', 'other@mail.test');
      await t
        .api()
        .post(`/api/v1/dev/bookings/${booking.id}/simulate-payment`)
        .set(auth(stranger.token))
        .expect(404);
    });

    it('keeps a paid booking from being deleted by hand while its money is in the ledger', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await book(customer.token, h.roomTypeId);
      await t
        .api()
        .post(`/api/v1/dev/bookings/${booking.id}/simulate-payment`)
        .set(auth(customer.token))
        .expect(200);

      // Even with its invoice gone, the wallet rows hold the booking: deleting it fails instead of unlinking them.
      await t.prisma.invoice.delete({ where: { bookingId: booking.id } });
      await expect(
        t.prisma.booking.delete({ where: { bookingId: booking.id } }),
      ).rejects.toMatchObject({ code: 'P2003' });
      const rows = await t.prisma.walletTransaction.findMany({
        where: { bookingId: booking.id },
      });
      expect(rows.map((r) => r.type)).toEqual(['BOOKING_PAYMENT']);
    });
  });

  describe('POST /dev/wallet/simulate-top-up', () => {
    it('credits the wallet as a transfer with the NAP content would', async () => {
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const res = await t
        .api()
        .post('/api/v1/dev/wallet/simulate-top-up')
        .set(auth(customer.token))
        .send({ amount: 750000 })
        .expect(200);
      expect(res.body.data).toMatchObject({ balanceAvailable: 750000 });
      const [row] = await t.prisma.walletTransaction.findMany({
        where: { wallet: { customerId: customer.id } },
      });
      expect(row).toMatchObject({
        type: 'TOPUP',
        bookingId: null,
        idempotencyKey: expect.stringMatching(/^sepay:sim-/),
      });
    });
  });

  describe('PaymentConfirmationService', () => {
    it('ignores a transaction seen before, also when delivered twice at once', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await book(customer.token, h.roomTypeId);

      const results = await Promise.all([
        payments.confirm(notice(booking.code)),
        payments.confirm(notice(booking.code)),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([
        'CONFIRMED',
        'DUPLICATE',
      ]);
      expect((await payments.confirm(notice(booking.code))).status).toBe(
        'DUPLICATE',
      );
      const wallet = await hotelWallet(h.hotelId);
      expect(wallet!.walletTransactions).toHaveLength(1);
      expect(wallet!.balancePending.toNumber()).toBe(2000000);
    });

    it('confirms nothing for an unknown code or more than the total', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await book(customer.token, h.roomTypeId);

      expect(await payments.confirm(notice('SR-000000-0000'))).toEqual({
        status: 'UNKNOWN_CODE',
      });
      expect(
        await payments.confirm(notice(booking.code, { amount: 2000001 })),
      ).toEqual({ status: 'AMOUNT_MISMATCH', bookingId: booking.id });
      const stored = await t.prisma.booking.findUniqueOrThrow({
        where: { bookingId: booking.id },
        include: { invoice: true },
      });
      expect([stored.status, stored.invoice!.paymentStatus]).toEqual([
        'PENDING',
        'UNPAID',
      ]);
      expect(
        await t.prisma.wallet.count({ where: { hotelId: h.hotelId } }),
      ).toBe(0);
    });

    it('reports late and second transfers without touching the money', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const late = await book(customer.token, h.roomTypeId);
      const paid = await book(customer.token, h.roomTypeId);

      await t.prisma.roomCalendars.updateMany({
        where: { bookingId: late.id },
        data: { holdExpiresAt: new Date(Date.now() - 1000) },
      });
      await t.app.get(HoldExpiryService).expireDue();
      expect(
        await payments.confirm(notice(late.code, { transactionId: 'late' })),
      ).toEqual({
        status: 'NOT_PENDING',
        bookingId: late.id,
        bookingStatus: 'EXPIRED',
      });

      await payments.confirm(notice(paid.code, { transactionId: 'first' }));
      expect(
        await payments.confirm(notice(paid.code, { transactionId: 'second' })),
      ).toEqual({
        status: 'NOT_PENDING',
        bookingId: paid.id,
        bookingStatus: 'CONFIRMED',
      });

      const wallet = await hotelWallet(h.hotelId);
      expect(wallet!.walletTransactions).toHaveLength(1);
      expect(wallet!.balancePending.toNumber()).toBe(2000000);
    });

    it('keeps one wallet per hotel and a running balance', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const first = await book(customer.token, h.roomTypeId);
      const second = await book(customer.token, h.roomTypeId);

      await payments.confirm(notice(first.code, { transactionId: 'a' }));
      await payments.confirm(notice(second.code, { transactionId: 'b' }));
      const wallet = await hotelWallet(h.hotelId);
      expect(
        wallet!.walletTransactions.map((w) => w.balanceAfter.toNumber()),
      ).toEqual([2000000, 4000000]);
      expect(wallet!.balancePending.toNumber()).toBe(4000000);
    });
  });

  describe('Topping up a short wallet (W4)', () => {
    const customerWallet = (customerId: string) =>
      t.prisma.wallet.findUnique({
        where: { customerId },
        include: { walletTransactions: { orderBy: { createdAt: 'asc' } } },
      });
    /** Stands in for an earlier refund. */
    const giveBalance = (customerId: string, amount: number) =>
      t.prisma.wallet.create({
        data: { customerId, ownerType: 'CUSTOMER', balanceAvailable: amount },
      });
    const payment = async (token: string, bookingId: string) =>
      (
        await t
          .api()
          .get(`/api/v1/bookings/${bookingId}`)
          .set(auth(token))
          .expect(200)
      ).body.data.payment as {
        amount: number;
        walletTopUp: {
          walletBalance: number;
          amount: number;
          qrImageUrl: string;
        } | null;
      };
    const stored = (bookingId: string) =>
      t.prisma.booking.findUniqueOrThrow({
        where: { bookingId },
        include: { invoice: true },
      });

    it('shows the customer the shortfall to transfer, and nothing to the hotel', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await book(customer.token, h.roomTypeId);
      expect(
        (await payment(customer.token, booking.id)).walletTopUp,
      ).toBeNull();

      await giveBalance(customer.id, 500000);
      const shown = await payment(customer.token, booking.id);
      expect(shown.amount).toBe(2000000);
      expect(shown.walletTopUp).toMatchObject({
        walletBalance: 500000,
        amount: 1500000,
      });
      const qr = new URL(shown.walletTopUp!.qrImageUrl).searchParams;
      expect([qr.get('amount'), qr.get('des')]).toEqual([
        '1500000',
        booking.code,
      ]);
      // The hotel never sees the customer's balance.
      expect((await payment(h.token, booking.id)).walletTopUp).toBeNull();
    });

    it('credits a transfer below the total, then pays the whole booking from the wallet once it covers it', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await book(customer.token, h.roomTypeId);

      expect(
        await payments.confirm(
          notice(booking.code, { amount: 800000, transactionId: 'top-1' }),
        ),
      ).toEqual({
        status: 'TOPPED_UP',
        bookingId: booking.id,
        walletBalance: 800000,
      });
      const waiting = await stored(booking.id);
      expect([waiting.status, waiting.invoice!.paymentStatus]).toEqual([
        'PENDING',
        'UNPAID',
      ]);
      expect(
        (await payment(customer.token, booking.id)).walletTopUp,
      ).toMatchObject({ walletBalance: 800000, amount: 1200000 });
      expect(
        await t.prisma.wallet.count({ where: { hotelId: h.hotelId } }),
      ).toBe(0);

      expect(
        await payments.confirm(
          notice(booking.code, { amount: 1200000, transactionId: 'top-2' }),
        ),
      ).toEqual({ status: 'CONFIRMED', bookingId: booking.id });
      const paid = await stored(booking.id);
      expect([
        paid.status,
        paid.invoice!.paymentStatus,
        paid.invoice!.paymentMethod,
      ]).toEqual(['CONFIRMED', 'PAID', 'WALLET']);
      expect(
        await t.prisma.roomCalendars.count({
          where: { bookingId: booking.id, status: 'BOOKED' },
        }),
      ).toBe(2);

      const wallet = await customerWallet(customer.id);
      expect(wallet!.balanceAvailable.toNumber()).toBe(0);
      expect(
        wallet!.walletTransactions.map((w) => [
          w.type,
          w.amount.toNumber(),
          w.idempotencyKey,
        ]),
      ).toEqual([
        ['TOPUP', 800000, 'sepay:top-1'],
        ['TOPUP', 1200000, 'sepay:top-2'],
        ['BOOKING_PAYMENT', -2000000, `wallet:${booking.id}:customer`],
      ]);
      const hotelSide = await hotelWallet(h.hotelId);
      expect(hotelSide!.balancePending.toNumber()).toBe(2000000);

      // The bank received the two top-ups; every wallet together holds the same.
      const today = day(0);
      const cash = await t.app
        .get(PlatformStatsService)
        .cashflow({ from: today, to: today });
      expect(cash.received).toMatchObject({
        sepay: 0,
        wallet: 2000000,
        topUps: 2000000,
        topUpCount: 2,
      });
      expect(cash.reconciliation).toEqual({
        bankExpected: 2000000,
        walletTotal: 2000000,
        difference: 0,
      });
    });

    it('adds the top-up to a balance the customer already had', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await book(customer.token, h.roomTypeId);
      await giveBalance(customer.id, 500000);

      // One transfer of the shortfall shown on the payment page is enough.
      const res = await t
        .api()
        .post(
          `/api/v1/dev/bookings/${booking.id}/simulate-payment?amount=1500000`,
        )
        .set(auth(customer.token))
        .expect(200);
      expect(res.body.data).toMatchObject({
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        invoice: { paymentMethod: 'WALLET' },
      });
      expect(
        (await customerWallet(customer.id))!.balanceAvailable.toNumber(),
      ).toBe(0);
    });

    it('keeps a top-up that arrives after the hold expired in the wallet, and tells the customer', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await book(customer.token, h.roomTypeId);
      await t.prisma.roomCalendars.updateMany({
        where: { bookingId: booking.id },
        data: { holdExpiresAt: new Date(Date.now() - 1000) },
      });
      await t.app.get(HoldExpiryService).expireDue();

      expect(
        await payments.confirm(
          notice(booking.code, { amount: 800000, transactionId: 'late-top' }),
        ),
      ).toEqual({
        status: 'TOPPED_UP',
        bookingId: booking.id,
        walletBalance: 800000,
      });
      expect((await stored(booking.id)).status).toBe('EXPIRED');
      expect(
        (await customerWallet(customer.id))!.balanceAvailable.toNumber(),
      ).toBe(800000);

      await t.app.get(BookingMailer).idle();
      const [notification] = await t.prisma.notification.findMany({
        where: { userAccountId: customer.id },
      });
      expect(notification).toMatchObject({
        type: 'PAYMENT',
        title: `Đã nạp 800.000 ₫ vào ví cho đơn ${booking.code}`,
      });
      expect(notification.message).toContain('không còn chờ thanh toán');
    });

    it('credits a resent top-up once', async () => {
      const h = await hotel();
      const customer = await t.signIn('CUSTOMER', 'guest@mail.test');
      const booking = await book(customer.token, h.roomTypeId);
      const top = notice(booking.code, {
        amount: 300000,
        transactionId: 'again',
      });

      expect(
        (await Promise.all([payments.confirm(top), payments.confirm(top)]))
          .map((r) => r.status)
          .sort(),
      ).toEqual(['DUPLICATE', 'TOPPED_UP']);
      expect((await payments.confirm(top)).status).toBe('DUPLICATE');
      const wallet = await customerWallet(customer.id);
      expect(wallet!.walletTransactions).toHaveLength(1);
      expect(wallet!.balanceAvailable.toNumber()).toBe(300000);
    });
  });
});
