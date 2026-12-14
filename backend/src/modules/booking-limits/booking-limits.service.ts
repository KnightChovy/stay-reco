import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import {
  type AdminBookingLimits,
  BOOKING_LIMIT_CEILINGS,
  BOOKING_LIMITS,
  daysBetween,
  STAY_LIMIT_KEYS,
  type StayLimits,
  updateBookingLimitsSchema,
  type UpdateBookingLimitsInput,
} from '@stayreco/shared';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction, AuditService } from '../audit/audit.service';

/** Stored as one JSON row of `ai_config` (no hotel), next to the AI settings: decision 2026-12-13. */
const LIMITS_KEY = 'platform.bookingLimits';
/** Read again after this long, so a change on another instance reaches this one. */
const CACHE_MS = 15_000;

export const DEFAULT_STAY_LIMITS: StayLimits = Object.fromEntries(
  STAY_LIMIT_KEYS.map((k) => [k, BOOKING_LIMITS[k]]),
) as StayLimits;

/** What a request asks for; a field left out is not checked. */
export interface StayAsked {
  checkIn?: string;
  checkOut?: string;
  guests?: number;
  /** Rooms of the whole booking, over all its room types. */
  rooms?: number;
  /** Room types of the booking. */
  items?: number;
}

/**
 * The stay limits of every booking (nights, rooms, room types, guests), set by the admin within
 * `BOOKING_LIMIT_CEILINGS`. Until the admin saves any, `BOOKING_LIMITS` decides, as before. Search, the hotel and room
 * type pages, the discount quote and `POST /bookings` check them, so the assistant, which calls the same services, is
 * held to them too.
 */
@Injectable()
export class BookingLimitsService {
  private readonly logger = new Logger(BookingLimitsService.name);
  private cache: {
    at: number;
    limits: StayLimits;
    updatedAt: Date | null;
  } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The limits in force. Cheap: read from the database at most every 15 seconds. */
  async limits(): Promise<StayLimits> {
    return (await this.load()).limits;
  }

  /** Forgets the cache, so the next call reads what was just saved. */
  invalidate() {
    this.cache = null;
  }

  private async load() {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache;
    const row = await this.prisma.aiConfig.findFirst({
      where: { hotelPartnerId: null, configKey: LIMITS_KEY, isActive: true },
      select: { configValue: true, updatedAt: true },
    });
    let limits = DEFAULT_STAY_LIMITS;
    let updatedAt: Date | null = null;
    if (row) {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(row.configValue);
      } catch {
        // reported below with any other invalid value
      }
      const valid = updateBookingLimitsSchema.safeParse(parsed);
      if (valid.success) {
        limits = valid.data;
        updatedAt = row.updatedAt;
      } else {
        this.logger.error(
          `ai_config ${LIMITS_KEY} is not a valid set of limits; using the defaults`,
        );
      }
    }
    this.cache = { at: Date.now(), limits, updatedAt };
    return this.cache;
  }

  /** `GET /admin/booking-limits`. */
  async view(): Promise<AdminBookingLimits> {
    const { limits, updatedAt } = await this.load();
    return {
      ...limits,
      defaults: DEFAULT_STAY_LIMITS,
      ceilings: BOOKING_LIMIT_CEILINGS,
      updatedAt: updatedAt?.toISOString() ?? null,
    };
  }

  /** `PUT /admin/booking-limits`: replaces the four limits, audited with what was before and after. */
  async update(
    adminId: string,
    input: UpdateBookingLimitsInput,
    meta: RequestMeta = {},
  ): Promise<AdminBookingLimits> {
    const before = await this.limits();
    const after: StayLimits = {
      maxNights: input.maxNights,
      maxRooms: input.maxRooms,
      maxItems: input.maxItems,
      maxGuests: input.maxGuests,
    };
    const value = JSON.stringify(after);
    const existing = await this.prisma.aiConfig.findFirst({
      where: { hotelPartnerId: null, configKey: LIMITS_KEY },
      select: { aiConfigId: true },
    });
    if (existing) {
      await this.prisma.aiConfig.update({
        where: { aiConfigId: existing.aiConfigId },
        data: { configValue: value, adminId, isActive: true },
      });
    } else {
      await this.prisma.aiConfig.create({
        data: {
          configKey: LIMITS_KEY,
          configValue: value,
          adminId,
          description: 'Stay limits of every booking',
        },
      });
    }
    this.invalidate();
    await this.audit.log(AuditAction.BOOKING_LIMITS_UPDATED, adminId, meta, {
      before,
      after,
    });
    return this.view();
  }

  /**
   * 400 VALIDATION_ERROR, one detail per limit passed, when the stay asks for more than the limits in force: the same
   * answer the request schemas gave when the limits were fixed. `roomsField` is where the rooms were sent (`items` when
   * they are summed over room types).
   */
  async assertStay(asked: StayAsked, roomsField: 'rooms' | 'items' = 'rooms') {
    const limits = await this.limits();
    const details: { field: string; message: string }[] = [];
    if (asked.checkIn && asked.checkOut) {
      const nights = daysBetween(asked.checkIn, asked.checkOut);
      if (nights > limits.maxNights) {
        details.push({
          field: 'checkOut',
          message: `at most ${limits.maxNights} nights`,
        });
      }
    }
    if (asked.items !== undefined && asked.items > limits.maxItems) {
      details.push({
        field: 'items',
        message: `at most ${limits.maxItems} room types`,
      });
    }
    if (asked.rooms !== undefined && asked.rooms > limits.maxRooms) {
      details.push({
        field: roomsField,
        message:
          roomsField === 'items'
            ? `at most ${limits.maxRooms} rooms in total`
            : `at most ${limits.maxRooms} rooms`,
      });
    }
    if (asked.guests !== undefined && asked.guests > limits.maxGuests) {
      details.push({
        field: 'guests',
        message: `at most ${limits.maxGuests} guests`,
      });
    }
    if (details.length) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Validation failed',
        details,
      });
    }
  }
}
