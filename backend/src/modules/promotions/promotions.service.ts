import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  campaignProblems,
  type CreatePromotionInput,
  type IssueVouchersInput,
  type Promotion,
  type PromotionListQuery,
  type PublicPromotion,
  type PublicPromotionListQuery,
  type UpdatePromotionInput,
  type Voucher,
} from '@stayreco/shared';
import { randomBytes } from 'crypto';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import {
  HotelAccessService,
  isUuid,
} from '../../common/hotel-access/hotel-access.service';
import { Paginated } from '../../common/http/api-response';
import {
  addDays,
  fromCalendarDate,
  toCalendarDate,
  todayInVietnam,
  vietnamDateTime,
} from '../../common/http/calendar-date';
import { toNumber } from '../../common/http/decimal';
import { pageArgs } from '../../common/http/pagination';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction, AuditService } from '../audit/audit.service';
import { bookableHotel } from '../stays/bookable';
import { campaignUsable, PLATFORM_DISCOUNT_CAP_PERCENT } from './discount';
import { toPromotion, toVoucher } from './promotions.mapper';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 10;

const promotionNotFound = () =>
  new NotFoundException({
    code: ErrorCode.PROMOTION_NOT_FOUND,
    message: 'Promotion not found',
  });

/**
 * Campaigns a hotel runs, and the personal codes handed out under them (BR-06).
 *
 * A `Promotion` is the campaign: it applies to a stay by itself, with no code typed. A `Voucher` is one customer's
 * personal code under a campaign, with its own cap and expiry. A booking takes one or the other, never both; which
 * one it takes is decided in `DiscountService`.
 */
@Injectable()
export class PromotionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly audit: AuditService,
  ) {}

  /** The hotel's campaigns, newest first; `active=true` keeps the ones a booking could use today. */
  async list(
    hotelId: string,
    query: PromotionListQuery,
  ): Promise<Paginated<Promotion>> {
    const today = todayInVietnam();
    const where = { hotelId } satisfies Prisma.PromotionWhereInput;
    const orderBy = [
      { createdAt: 'desc' as const },
      { promotionId: 'asc' as const },
    ];
    if (query.active) {
      // `usable` is computed, not a column, so it is filtered over every campaign and only then paged: filtering one
      // page would drop usable campaigns that sit on a later page and report that page's length as the total.
      const usable = (await this.prisma.promotion.findMany({ where, orderBy }))
        .map((p) => toPromotion(p, today))
        .filter((p) => p.usable);
      return Paginated.of(pageOf(usable, query), {
        ...query,
        total: usable.length,
      });
    }
    const [rows, total] = await Promise.all([
      this.prisma.promotion.findMany({ where, orderBy, ...pageArgs(query) }),
      this.prisma.promotion.count({ where }),
    ]);
    return Paginated.of(
      rows.map((p) => toPromotion(p, today)),
      { ...query, total },
    );
  }

  async create(
    hotelId: string,
    input: CreatePromotionInput,
    actorId: string,
    meta: RequestMeta = {},
  ): Promise<Promotion> {
    const promotion = await this.prisma.promotion.create({
      data: {
        hotelId,
        name: input.name,
        description: input.description ?? null,
        discountType: input.discountType,
        discountValue: new Prisma.Decimal(input.discountValue),
        minBookingAmount:
          input.minBookingAmount === undefined
            ? null
            : new Prisma.Decimal(input.minBookingAmount),
        maxUses: input.maxUses ?? null,
        validFrom: input.validFrom ? fromCalendarDate(input.validFrom) : null,
        validTo: input.validTo ? fromCalendarDate(input.validTo) : null,
        isActive: input.isActive ?? true,
        requiresCode: input.requiresCode ?? false,
      },
    });
    await this.audit.log(AuditAction.PROMOTION_CREATED, actorId, meta, {
      promotionId: promotion.promotionId,
      hotelId,
      name: input.name,
    });
    return toPromotion(promotion, todayInVietnam());
  }

  /**
   * Changes a campaign. `currentUses` is never touched here: the bookings that already took the discount keep it,
   * and lowering `maxUses` below them simply stops the campaign rather than rewriting history.
   *
   * The terms are checked again on the campaign as it will be, not only on what was sent: `{ discountValue: 500 }`
   * passes the schema alone, and on a `PERCENTAGE` campaign it would take every stay down to 0.
   */
  async update(
    user: AuthUser,
    promotionId: string,
    input: UpdatePromotionInput,
    meta: RequestMeta = {},
  ): Promise<Promotion> {
    const current = await this.ownedPromotion(user, promotionId);
    const problems = campaignProblems({
      discountType: input.discountType ?? current.discountType,
      discountValue: input.discountValue ?? toNumber(current.discountValue),
      validFrom:
        input.validFrom ??
        (current.validFrom && toCalendarDate(current.validFrom)),
      validTo:
        input.validTo ?? (current.validTo && toCalendarDate(current.validTo)),
    });
    if (problems.length) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Validation failed',
        details: problems,
      });
    }
    const promotion = await this.prisma.promotion.update({
      where: { promotionId },
      data: {
        ...(input.name !== undefined && { name: input.name }),
        ...(input.description !== undefined && {
          description: input.description,
        }),
        ...(input.discountType !== undefined && {
          discountType: input.discountType,
        }),
        ...(input.discountValue !== undefined && {
          discountValue: new Prisma.Decimal(input.discountValue),
        }),
        ...(input.minBookingAmount !== undefined && {
          minBookingAmount: new Prisma.Decimal(input.minBookingAmount),
        }),
        ...(input.maxUses !== undefined && { maxUses: input.maxUses }),
        ...(input.validFrom !== undefined && {
          validFrom: fromCalendarDate(input.validFrom),
        }),
        ...(input.validTo !== undefined && {
          validTo: fromCalendarDate(input.validTo),
        }),
        ...(input.isActive !== undefined && { isActive: input.isActive }),
        ...(input.requiresCode !== undefined && {
          requiresCode: input.requiresCode,
        }),
      },
    });
    await this.audit.log(AuditAction.PROMOTION_UPDATED, user.accountId, meta, {
      promotionId,
      changed: Object.keys(input),
    });
    return toPromotion(promotion, todayInVietnam());
  }

  /**
   * Switches a campaign off. It is never deleted: bookings point at it through `booking.promotion_id`, and the
   * discounts already given have to stay readable.
   */
  async deactivate(
    user: AuthUser,
    promotionId: string,
    meta: RequestMeta = {},
  ): Promise<Promotion> {
    await this.ownedPromotion(user, promotionId);
    const promotion = await this.prisma.promotion.update({
      where: { promotionId },
      data: { isActive: false },
    });
    await this.audit.log(AuditAction.PROMOTION_UPDATED, user.accountId, meta, {
      promotionId,
      changed: ['isActive'],
      isActive: false,
    });
    return toPromotion(promotion, todayInVietnam());
  }

  /** Hands a personal code to each customer of a campaign, under the campaign's own terms. */
  async issueVouchers(
    user: AuthUser,
    promotionId: string,
    input: IssueVouchersInput,
    meta: RequestMeta = {},
  ): Promise<Voucher[]> {
    const promotion = await this.ownedPromotion(user, promotionId);
    if (!campaignUsable(promotion, todayInVietnam())) {
      throw new ConflictException({
        code: ErrorCode.PROMOTION_NOT_ACTIVE,
        message: 'The campaign is switched off, out of dates or out of uses',
      });
    }
    const customers = input.audience
      ? await this.pastGuests(promotion, input.stayedSince)
      : await this.prisma.customer.findMany({
          where: { customerId: { in: input.customerIds } },
          select: { customerId: true },
        });
    if (
      !input.audience &&
      customers.length !== new Set(input.customerIds).size
    ) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'One of the customers does not exist',
      });
    }
    // Every past guest already holds a code of this campaign: nothing to hand out, and the campaign stays as it is.
    if (!customers.length) return [];

    // One INSERT for every code: all or none, and a single round trip however many customers (up to 100) there are,
    // so it neither holds a transaction open nor sends queries to one connection at once. The campaign was just read.
    const maxDiscount =
      input.maxDiscount === undefined
        ? null
        : new Prisma.Decimal(input.maxDiscount);
    // Good for the whole of its last day in Vietnam, as a campaign's `validTo` is: the last instant of that day, not
    // the UTC midnight that starts it (07:00 in Vietnam). One millisecond short of the next midnight, so a screen
    // showing it in Vietnam time still shows the date that was set.
    const expiresAt = input.expiresAt
      ? new Date(
          vietnamDateTime(addDays(input.expiresAt, 1), '00:00').getTime() - 1,
        )
      : null;
    // Handing out codes means the campaign is for chosen customers, so it stops applying to everyone, in the same
    // transaction as the codes: a booking can never see the codes issued and the campaign still automatic.
    const [, created] = await this.prisma.$transaction([
      this.prisma.promotion.update({
        where: { promotionId },
        data: { requiresCode: true },
      }),
      this.prisma.voucher.createManyAndReturn({
        data: customers.map(({ customerId }) => ({
          promotionId,
          customerId,
          code: voucherCode(),
          discountType: promotion.discountType,
          discountValue: promotion.discountValue,
          maxDiscount,
          expiresAt,
        })),
      }),
    ]);
    const vouchers = created.map((voucher) => ({
      ...voucher,
      promotion: { ...promotion, requiresCode: true },
    }));
    await this.audit.log(AuditAction.VOUCHERS_ISSUED, user.accountId, meta, {
      promotionId,
      count: vouchers.length,
    });
    const today = todayInVietnam();
    return vouchers.map((v) => toVoucher(v, today));
  }

  /** The signed-in customer's codes, the spent and expired ones included, newest first. */
  async listMine(customerId: string, query: PromotionListQuery) {
    const today = todayInVietnam();
    const where = { customerId } satisfies Prisma.VoucherWhereInput;
    const orderBy = [
      { createdAt: 'desc' as const },
      { voucherId: 'asc' as const },
    ];
    if (query.active) {
      // Same as `list`: `usable` is computed, so it is filtered over all of the customer's codes before paging.
      const usable = (
        await this.prisma.voucher.findMany({
          where,
          include: { promotion: true },
          orderBy,
        })
      )
        .map((v) => toVoucher(v, today))
        .filter((v) => v.usable);
      return Paginated.of(pageOf(usable, query), {
        ...query,
        total: usable.length,
      });
    }
    const [rows, total] = await Promise.all([
      this.prisma.voucher.findMany({
        where,
        include: { promotion: true },
        orderBy,
        ...pageArgs(query),
      }),
      this.prisma.voucher.count({ where }),
    ]);
    return Paginated.of(
      rows.map((v) => toVoucher(v, today)),
      { ...query, total },
    );
  }

  /** The campaign, checked to belong to a hotel the caller may change. */
  /**
   * The campaigns a stay gets by itself today, for anyone (`GET /promotions`): switched on, inside their dates, with
   * uses left, not code-only, at a hotel that is on sale (or the platform's own, which apply at every hotel). Few
   * enough to filter and sort in memory, which also lets the "uses left" check compare two columns.
   */
  async listPublic(
    query: PublicPromotionListQuery,
  ): Promise<Paginated<PublicPromotion>> {
    const today = todayInVietnam();
    if (query.hotelId) {
      const onSale = await this.prisma.hotel.count({
        where: { ...bookableHotel, hotelId: query.hotelId },
      });
      if (!onSale)
        return Paginated.of<PublicPromotion>([], { ...query, total: 0 });
    }
    const ofHotels: Prisma.HotelWhereInput = {
      ...bookableHotel,
      ...(query.hotelId && { hotelId: query.hotelId }),
      ...(query.city && {
        city: { equals: query.city, mode: 'insensitive' as const },
      }),
    };
    const campaigns = (
      await this.prisma.promotion.findMany({
        where: {
          isActive: true,
          requiresCode: false,
          OR: [{ hotel: ofHotels }, { hotelId: null }],
        },
        include: {
          hotel: {
            select: {
              hotelId: true,
              name: true,
              city: true,
              starRating: true,
              hotelImages: {
                where: { isCover: true },
                take: 1,
                select: { imageUrl: true },
              },
            },
          },
        },
      })
    ).filter((p) => campaignUsable(p, today));

    const sorted = campaigns.sort(publicOrder(query.sort));
    const start = (query.page - 1) * query.pageSize;
    const page = sorted.slice(start, start + query.pageSize);
    const hotelIds = [
      ...new Set(page.flatMap((p) => (p.hotelId ? [p.hotelId] : []))),
    ];
    const ratings = hotelIds.length
      ? await this.prisma.review.groupBy({
          by: ['hotelId'],
          where: { hotelId: { in: hotelIds }, isVisible: true },
          _avg: { overallRating: true },
        })
      : [];
    const rating = new Map(
      ratings.map((r) => [r.hotelId, toNumber(r._avg.overallRating ?? null)]),
    );
    return Paginated.of(
      page.map((p) => ({
        id: p.promotionId,
        name: p.name,
        description: p.description,
        discountType: p.discountType,
        discountValue: toNumber(p.discountValue),
        maxDiscountPercent:
          p.hotelId === null ? PLATFORM_DISCOUNT_CAP_PERCENT : null,
        minBookingAmount: toNumber(p.minBookingAmount),
        validFrom: p.validFrom ? toCalendarDate(p.validFrom) : null,
        validTo: p.validTo ? toCalendarDate(p.validTo) : null,
        usesLeft: p.maxUses === null ? null : p.maxUses - p.currentUses,
        hotel: p.hotel && {
          id: p.hotel.hotelId,
          name: p.hotel.name,
          city: p.hotel.city,
          starRating: p.hotel.starRating,
          coverImageUrl: p.hotel.hotelImages[0]?.imageUrl ?? null,
          rating: roundRating(rating.get(p.hotel.hotelId) ?? null),
        },
      })),
      { ...query, total: sorted.length },
    );
  }

  /**
   * The guests a campaign's codes go to with `audience: "PAST_GUESTS"`: everyone who completed a stay at its hotel
   * (since `stayedSince` when given) and holds no code of it yet, so sending again reaches only the new ones.
   */
  private async pastGuests(
    promotion: { promotionId: string; hotelId: string | null },
    stayedSince?: string,
  ) {
    if (!promotion.hotelId) return [];
    return this.prisma.customer.findMany({
      where: {
        bookings: {
          some: {
            hotelId: promotion.hotelId,
            status: 'COMPLETED',
            ...(stayedSince && {
              checkOutDate: { gte: fromCalendarDate(stayedSince) },
            }),
          },
        },
        vouchers: { none: { promotionId: promotion.promotionId } },
      },
      select: { customerId: true },
    });
  }

  private async ownedPromotion(user: AuthUser, promotionId: string) {
    const promotion = isUuid(promotionId)
      ? await this.prisma.promotion.findUnique({ where: { promotionId } })
      : null;
    await this.access.assertResource(
      user,
      promotion?.hotelId ?? undefined,
      'owner',
      promotionNotFound,
    );
    return promotion!;
  }
}

/**
 * A code a person can read out over the phone: no lowercase, and no 0/O or 1/I to mistype. 32^10 is far beyond what
 * a hotel will ever issue, and the unique column catches a clash anyway. Exported for the platform's welcome code.
 */
export function voucherCode(): string {
  const bytes = randomBytes(CODE_LENGTH);
  let code = '';
  for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return code;
}

/** One page of rows already filtered in memory, with the same page arithmetic as `pageArgs`. */
function pageOf<T>(rows: T[], query: { page: number; pageSize: number }): T[] {
  const { skip, take } = pageArgs(query);
  return rows.slice(skip, skip + take);
}

const roundRating = (value: number | null) =>
  value === null ? null : Math.round(value * 10) / 10;

/**
 * The order of the public list. `ending_soon`: the last day first, open-ended last. `biggest`: percentages before
 * fixed amounts (a percent of a stay is usually the larger), each the largest first. `newest`: the latest started.
 * Ties go to the newest, then the id, so the pages never shuffle.
 */
function publicOrder(sort: PublicPromotionListQuery['sort']) {
  type Row = {
    promotionId: string;
    discountType: string;
    discountValue: Prisma.Decimal;
    validTo: Date | null;
    createdAt: Date;
  };
  const newest = (a: Row, b: Row) =>
    b.createdAt.getTime() - a.createdAt.getTime() ||
    a.promotionId.localeCompare(b.promotionId);
  if (sort === 'newest') return newest;
  if (sort === 'biggest') {
    return (a: Row, b: Row) =>
      (a.discountType === 'PERCENTAGE' ? 0 : 1) -
        (b.discountType === 'PERCENTAGE' ? 0 : 1) ||
      b.discountValue.comparedTo(a.discountValue) ||
      newest(a, b);
  }
  return (a: Row, b: Row) =>
    (a.validTo?.getTime() ?? Infinity) - (b.validTo?.getTime() ?? Infinity) ||
    newest(a, b);
}
