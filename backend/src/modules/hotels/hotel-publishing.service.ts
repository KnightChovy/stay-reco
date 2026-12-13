import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  HOTEL_PUBLISH_RULES,
  type HotelPublication,
  type PublishHotelInput,
} from '@stayreco/shared';
import { lockHotel } from '../../common/db/locks';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction, AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { sellableRoomType } from '../stays/bookable';
import { publishedOf } from './hotel.mapper';

type Db = PrismaService | Prisma.TransactionClient;
type Missing = { field: string; message: string };

const DAY_MS = 86_400_000;
const PARTNER_HOTEL_LINK = '/partner/verification';

const statusConflict = (message: string) =>
  new ConflictException({ code: ErrorCode.HOTEL_STATUS_CONFLICT, message });

/**
 * Going on sale (decision 2026-12-13). Approving a hotel verifies it; the owner then puts it on sale at once, or at a
 * scheduled time the way a marketing post is scheduled (`PublishHotelDueService` runs every minute), and may take it
 * off sale again: that stops new bookings only, bookings already made stay. Going on sale needs at least 3 hotel
 * photos and a room type with a base price and a room, checked when asked and again when the scheduled time comes.
 */
@Injectable()
export class HotelPublishingService {
  private readonly logger = new Logger(HotelPublishingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** `GET /hotels/:hotelId/publication`: where the hotel stands and what still stops it going on sale. */
  async view(hotelId: string, db: Db = this.prisma): Promise<HotelPublication> {
    const hotel = await db.hotel.findUniqueOrThrow({
      where: { hotelId },
      select: {
        status: true,
        isPublished: true,
        publishAt: true,
        publishedAt: true,
        hotelPartner: { select: { status: true } },
      },
    });
    const { photos, sellableRoomTypes, missing } = await this.readiness(
      hotelId,
      hotel.status,
      db,
    );
    return {
      status: hotel.status,
      onSale:
        hotel.status === 'ACTIVE' &&
        hotel.isPublished &&
        hotel.hotelPartner.status !== 'SUSPENDED',
      isPublished: publishedOf(hotel),
      publishAt: hotel.publishAt?.toISOString() ?? null,
      publishedAt: hotel.publishedAt?.toISOString() ?? null,
      photos,
      sellableRoomTypes,
      missing,
    };
  }

  private async readiness(hotelId: string, status: string, db: Db) {
    const [photos, sellableRoomTypes] = await Promise.all([
      db.hotelImage.count({ where: { hotelId } }),
      db.roomType.count({
        where: { hotelId, ...sellableRoomType, rooms: { some: {} } },
      }),
    ]);
    const missing: Missing[] = [];
    if (status !== 'ACTIVE') {
      missing.push({
        field: 'status',
        message: `the hotel must be verified (ACTIVE); it is ${status}`,
      });
    }
    if (photos < HOTEL_PUBLISH_RULES.minPhotos) {
      missing.push({
        field: 'photos',
        message: `at least ${HOTEL_PUBLISH_RULES.minPhotos} hotel photos; it has ${photos}`,
      });
    }
    if (!sellableRoomTypes) {
      missing.push({
        field: 'roomTypes',
        message: 'at least one room type with a base price and a room',
      });
    }
    return { photos, sellableRoomTypes, missing };
  }

  /**
   * `POST /hotels/:hotelId/publish`: on sale now (`publishNow`), at `scheduledAt` (future, at most 90 days ahead), or
   * at the job's next run when neither is sent. Scheduling again replaces the time.
   */
  async publish(
    ownerId: string,
    hotelId: string,
    input: PublishHotelInput,
    meta: RequestMeta = {},
    now = new Date(),
  ): Promise<HotelPublication> {
    const at = input.scheduledAt ? new Date(input.scheduledAt) : null;
    if (at && at.getTime() <= now.getTime()) {
      throw validation('scheduledAt', 'must be in the future');
    }
    if (
      at &&
      at.getTime() > now.getTime() + HOTEL_PUBLISH_RULES.maxDaysAhead * DAY_MS
    ) {
      throw validation(
        'scheduledAt',
        `at most ${HOTEL_PUBLISH_RULES.maxDaysAhead} days ahead`,
      );
    }
    const result = await this.prisma.$transaction(async (tx) => {
      await lockHotel(tx, hotelId);
      const hotel = await tx.hotel.findUniqueOrThrow({
        where: { hotelId },
        select: { status: true, isPublished: true },
      });
      if (hotel.status === 'ACTIVE' && hotel.isPublished) {
        throw statusConflict('The hotel is already on sale');
      }
      const { missing } = await this.readiness(hotelId, hotel.status, tx);
      if (missing.some((m) => m.field === 'status')) {
        throw statusConflict(
          `Only a verified (ACTIVE) hotel can go on sale; this one is ${hotel.status}`,
        );
      }
      if (missing.length) throw notReady(missing);
      await tx.hotel.update({
        where: { hotelId },
        data: input.publishNow
          ? { isPublished: true, publishedAt: now, publishAt: null }
          : { publishAt: at ?? now },
      });
      return this.view(hotelId, tx);
    });
    await this.audit.log(
      input.publishNow
        ? AuditAction.HOTEL_PUBLISHED
        : AuditAction.HOTEL_PUBLISH_SCHEDULED,
      ownerId,
      meta,
      { hotelId, publishAt: result.publishAt },
    );
    return result;
  }

  /** `DELETE /hotels/:hotelId/publish`: forgets the scheduled time; the hotel stays off sale. */
  async cancelSchedule(
    ownerId: string,
    hotelId: string,
    meta: RequestMeta = {},
  ): Promise<HotelPublication> {
    const { count } = await this.prisma.hotel.updateMany({
      where: { hotelId, publishAt: { not: null } },
      data: { publishAt: null },
    });
    if (!count) throw statusConflict('Nothing is scheduled');
    await this.audit.log(AuditAction.HOTEL_PUBLISH_CANCELLED, ownerId, meta, {
      hotelId,
    });
    return this.view(hotelId);
  }

  /** `POST /hotels/:hotelId/unpublish`: off sale for new bookings; bookings already made stay as they are. */
  async unpublish(
    ownerId: string,
    hotelId: string,
    meta: RequestMeta = {},
  ): Promise<HotelPublication> {
    const { count } = await this.prisma.hotel.updateMany({
      where: { hotelId, isPublished: true },
      data: { isPublished: false, publishAt: null },
    });
    if (!count) throw statusConflict('The hotel is not on sale');
    await this.audit.log(AuditAction.HOTEL_UNPUBLISHED, ownerId, meta, {
      hotelId,
    });
    return this.view(hotelId);
  }

  /**
   * Puts on sale the hotels whose scheduled time has come (the job, every minute). Each is taken under its lock and
   * checked again: a hotel no longer ready (photos removed, suspended) loses its time and the owner is told why.
   */
  async publishDue(
    now = new Date(),
    take = 20,
  ): Promise<{ published: number; failed: number }> {
    const due = await this.prisma.hotel.findMany({
      where: { publishAt: { lte: now }, isPublished: false },
      orderBy: { publishAt: 'asc' },
      take,
      select: { hotelId: true },
    });
    let published = 0;
    let failed = 0;
    for (const { hotelId } of due) {
      try {
        const outcome = await this.publishOne(hotelId, now);
        if (outcome === 'PUBLISHED') published++;
        else if (outcome === 'FAILED') failed++;
      } catch (err) {
        failed++;
        this.logger.error(`Publishing hotel ${hotelId} threw: ${String(err)}`);
      }
    }
    return { published, failed };
  }

  private async publishOne(hotelId: string, now: Date) {
    const outcome = await this.prisma.$transaction(async (tx) => {
      await lockHotel(tx, hotelId);
      const hotel = await tx.hotel.findUniqueOrThrow({
        where: { hotelId },
        select: {
          name: true,
          status: true,
          isPublished: true,
          publishAt: true,
          hotelPartnerId: true,
        },
      });
      // Another run took it, or the owner cancelled or published meanwhile.
      if (hotel.isPublished || !hotel.publishAt || hotel.publishAt > now) {
        return null;
      }
      const { missing } = await this.readiness(hotelId, hotel.status, tx);
      if (missing.length) {
        await tx.hotel.update({
          where: { hotelId },
          data: { publishAt: null },
        });
        return { kind: 'FAILED' as const, hotel, missing };
      }
      await tx.hotel.update({
        where: { hotelId },
        data: { isPublished: true, publishedAt: now, publishAt: null },
      });
      return { kind: 'PUBLISHED' as const, hotel, missing };
    });
    if (!outcome) return 'SKIPPED';
    const { kind, hotel, missing } = outcome;
    if (kind === 'PUBLISHED') {
      await this.audit.log(
        AuditAction.HOTEL_PUBLISHED,
        null,
        {},
        {
          hotelId,
          scheduled: true,
        },
      );
      await this.tell(
        hotel.hotelPartnerId,
        `Khách sạn ${hotel.name} đã mở bán`,
        'Khách sạn đã mở bán theo lịch: khách có thể tìm thấy và đặt phòng từ bây giờ.',
      );
    } else {
      await this.audit.log(
        AuditAction.HOTEL_PUBLISH_FAILED,
        null,
        {},
        {
          hotelId,
          missing,
        },
      );
      await this.tell(
        hotel.hotelPartnerId,
        `Khách sạn ${hotel.name} chưa mở bán được`,
        `Đến giờ đã lên lịch nhưng khách sạn chưa đủ điều kiện mở bán: ${missing
          .map(missingText)
          .join('; ')}. Hãy bổ sung rồi mở bán hoặc lên lịch lại.`,
      );
    }
    return kind;
  }

  private async tell(userAccountId: string, title: string, message: string) {
    try {
      await this.notifications.create({
        userAccountId,
        type: 'SYSTEM',
        title,
        message,
        link: PARTNER_HOTEL_LINK,
      });
    } catch (err) {
      this.logger.error(`Notifying ${userAccountId} failed: ${String(err)}`);
    }
  }
}

const validation = (field: string, message: string) =>
  new BadRequestException({
    code: ErrorCode.VALIDATION_ERROR,
    message: 'Validation failed',
    details: [{ field, message }],
  });

const notReady = (missing: Missing[]) =>
  new ConflictException({
    code: ErrorCode.HOTEL_NOT_READY_TO_PUBLISH,
    message: 'The hotel is not ready to go on sale',
    details: missing,
  });

/** The owner reads Vietnamese; `details` stay in English for the apps, like every other error. */
const missingText = (m: Missing) =>
  m.field === 'photos'
    ? `cần ít nhất ${HOTEL_PUBLISH_RULES.minPhotos} ảnh khách sạn`
    : m.field === 'roomTypes'
      ? 'cần ít nhất một loại phòng có giá và có phòng'
      : 'khách sạn không còn ở trạng thái hoạt động';
