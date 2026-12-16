import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  HotelImportQuery,
  HotelImportResult,
  VerificationDraft,
} from '@stayreco/shared';
import { FieldCipher } from '../../../common/crypto/field-cipher';
import { lockAccount, lockHotel } from '../../../common/db/locks';
import type { AuthUser } from '../../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../../common/errors/error-code';
import { HotelAccessService } from '../../../common/hotel-access/hotel-access.service';
import type { Env } from '../../../config/env';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { basePriceRow, basePriceWhere } from '../../rooms/room.mapper';
import { StorageService } from '../../storage/storage.service';
import {
  CANCELLATION_KEYS,
  LATE_CHECKOUT_KEYS,
  POLICY_PREFIX,
  toCancellationRows,
  toHotelData,
  toLateCheckoutRows,
} from '../hotel.mapper';
import { assertNotDuplicate } from '../hotel-duplicate';
import {
  nameKey,
  parseHotelWorkbook,
  type CatalogIds,
  type ParsedHotel,
} from './hotel-import.parser';
import { buildHotelTemplate } from './hotel-import.template';
import {
  DRAFT_DOCUMENT_PREFIX,
  DRAFT_PREFIX,
  draftRowSelect,
  draftRowsWhere,
  fromDraftRows,
  toDraftRows,
} from './verification-draft';

/** The hotel fields a re-import may clear: an empty cell in the workbook means "none". */
const CLEARABLE = [
  'description',
  'latitude',
  'longitude',
  'starRating',
  'phone',
  'website',
  'checkInTime',
  'checkOutTime',
] as const;

/**
 * Onboarding by Excel (decisions I1–I6). The workbook is read and checked in full before anything is written; then
 * the hotel, its room configuration, amenities, policies, room types, rooms and the verification draft are written
 * in one transaction, so a partner never ends up with half a hotel.
 */
@Injectable()
export class HotelImportService {
  private readonly cipher: FieldCipher;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
    private readonly storage: StorageService,
    config: ConfigService<Env, true>,
  ) {
    this.cipher = new FieldCipher(
      config.get('BENEFICIARY_ENCRYPTION_KEY', { infer: true }),
    );
  }

  /** The empty workbook, or (`example`) the sample hotel used for demos. */
  async template({ example = false } = {}): Promise<Buffer> {
    const [amenities, bedTypes] = await Promise.all([
      // Grouped, so related amenities sit together on the tick sheet.
      this.prisma.amenity.findMany({
        select: { name: true, category: true },
        orderBy: [{ category: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.bedType.findMany({
        select: { name: true },
        orderBy: { name: 'asc' },
      }),
    ]);
    return buildHotelTemplate(
      {
        amenities,
        bedTypes: bedTypes.map((b) => b.name),
      },
      { example },
    );
  }

  /**
   * A new DRAFT hotel from the workbook, or (`hotelId`) the same workbook over a DRAFT hotel of the partner: its
   * details, policies, rooms and draft are replaced; room types are matched by name, so their photos stay.
   */
  async import(
    user: AuthUser,
    file: Buffer,
    query: HotelImportQuery,
    hotelId?: string,
  ): Promise<HotelImportResult> {
    await this.access.assertPartnerNotSuspended(user.accountId);
    if (hotelId) await this.assertDraft(hotelId);

    const { parsed, errors, warnings } = await parseHotelWorkbook(
      file,
      await this.catalogIds(),
    );
    if (!parsed) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: `The workbook has ${errors.length} problem(s)`,
        details: errors.map((e) => ({
          field: e.cell ? `${e.sheet}!${e.cell}` : e.sheet,
          message: e.message,
        })),
      });
    }

    const summary = {
      hotelName: parsed.hotel.name,
      roomTypes: parsed.roomTypes.length,
      rooms: parsed.rooms.reduce((n, r) => n + r.numbers.length, 0),
      amenities: parsed.amenityIds.length,
      draft: { missing: parsed.draftMissing },
      warnings,
    };
    // Already in the file check (dry run), so the partner learns before importing; checked again under the lock below.
    await assertNotDuplicate(
      this.prisma,
      user.accountId,
      parsed.hotel,
      hotelId,
    );
    if (query.dryRun === 'true') {
      return { dryRun: true, hotelId: null, ...summary };
    }

    const removedImages: string[] = [];
    const id = await this.prisma.$transaction(
      async (tx) => {
        // The partner first, then the hotel: the order every other partner lock follows.
        await lockAccount(tx, user.accountId);
        await assertNotDuplicate(tx, user.accountId, parsed.hotel, hotelId);
        let target = hotelId;
        if (target) {
          await lockHotel(tx, target);
          await this.assertDraft(target, tx);
          await tx.hotel.update({
            where: { hotelId: target },
            data: {
              ...toHotelData(parsed.hotel),
              // After the mapping, which turns an empty time into `undefined` ("leave as is").
              ...Object.fromEntries(
                CLEARABLE.filter((k) => parsed.hotel[k] === undefined).map(
                  (k) => [k, null],
                ),
              ),
            },
          });
        } else {
          target = (
            await tx.hotel.create({
              data: {
                ...toHotelData(parsed.hotel),
                hotelPartnerId: user.accountId,
              },
              select: { hotelId: true },
            })
          ).hotelId;
        }
        await this.writeDetails(tx, target, parsed, removedImages);
        return target;
      },
      { timeout: 30_000 },
    );
    // Photos of room types the new workbook no longer has: only once the rows are gone for good.
    for (const key of removedImages) await this.storage.deleteImage(key);
    return { dryRun: false, hotelId: id, ...summary };
  }

  /** The verification draft for the wizard: what the workbook gave, and what is still missing. */
  async draft(hotelId: string): Promise<VerificationDraft> {
    const rows = await this.prisma.hotelProperties.findMany({
      where: draftRowsWhere(hotelId),
      select: draftRowSelect,
    });
    return fromDraftRows(rows, this.cipher);
  }

  private async writeDetails(
    tx: Prisma.TransactionClient,
    hotelId: string,
    parsed: ParsedHotel,
    removedImages: string[],
  ) {
    await tx.hotelRoomConfig.upsert({
      where: { hotelId },
      create: { hotelId, ...parsed.roomConfig },
      update: parsed.roomConfig,
    });

    await tx.hotelAmenity.deleteMany({ where: { hotelId } });
    await tx.hotelAmenity.createMany({
      data: parsed.amenityIds.map((amenityId) => ({ hotelId, amenityId })),
    });

    // Policies, cancellation and late check-out rows, and the draft: the workbook is the whole truth for them. The
    // draft's documents are not in the workbook, so they stay.
    await tx.hotelProperties.deleteMany({
      where: {
        hotelId,
        verificationRequestId: null,
        OR: [
          { propertyKey: { startsWith: POLICY_PREFIX } },
          {
            propertyKey: { startsWith: DRAFT_PREFIX },
            NOT: { propertyKey: { startsWith: DRAFT_DOCUMENT_PREFIX } },
          },
          { propertyKey: { in: Object.values(CANCELLATION_KEYS) } },
          { propertyKey: { in: Object.values(LATE_CHECKOUT_KEYS) } },
        ],
      },
    });
    await tx.hotelProperties.createMany({
      data: [
        ...Object.entries(parsed.policies).map(([key, value]) => ({
          propertyKey: POLICY_PREFIX + key,
          propertyValue: value,
        })),
        ...(parsed.cancellation ? toCancellationRows(parsed.cancellation) : []),
        ...(parsed.lateCheckout ? toLateCheckoutRows(parsed.lateCheckout) : []),
        ...toDraftRows(parsed.draft, this.cipher),
      ].map((row) => ({ ...row, hotelId })),
    });

    // Rooms are replaced: a DRAFT hotel has no bookings, only nights the partner may have closed, per-room prices
    // and room photos.
    const inHotel = { room: { roomType: { hotelId } } };
    await tx.roomCalendars.deleteMany({ where: inHotel });
    await tx.roomImage.deleteMany({ where: inHotel });
    await tx.price.deleteMany({ where: inHotel });
    await tx.room.deleteMany({ where: { roomType: { hotelId } } });

    const existing = await tx.roomType.findMany({
      where: { hotelId },
      select: { roomTypeId: true, name: true },
    });
    const byName = new Map(
      existing.map((t) => [nameKey(t.name), t.roomTypeId]),
    );
    const ids = new Map<string, string>();
    for (const input of parsed.roomTypes) {
      const { beds, amenityIds, basePrice, areaSqm, ...fields } = input;
      const current = byName.get(nameKey(input.name));
      if (current) {
        byName.delete(nameKey(input.name));
        await tx.roomType.update({
          where: { roomTypeId: current },
          data: {
            ...fields,
            description: fields.description ?? null,
            baseAreaSqm: areaSqm,
          },
        });
        await tx.roomTypeBed.deleteMany({ where: { roomTypeId: current } });
        await tx.roomTypeBed.createMany({
          data: beds.map((b) => ({ ...b, roomTypeId: current })),
        });
        await tx.roomTypeAmenity.deleteMany({ where: { roomTypeId: current } });
        await tx.roomTypeAmenity.createMany({
          data: amenityIds.map((amenityId) => ({
            amenityId,
            roomTypeId: current,
          })),
        });
        const { count } = await tx.price.updateMany({
          where: { roomTypeId: current, ...basePriceWhere },
          data: { pricePerNight: basePrice },
        });
        if (!count) {
          await tx.price.create({
            data: { roomTypeId: current, ...basePriceRow(basePrice) },
          });
        }
        ids.set(nameKey(input.name), current);
      } else {
        const created = await tx.roomType.create({
          data: {
            hotelId,
            ...fields,
            baseAreaSqm: areaSqm,
            roomTypeBeds: { create: beds },
            roomTypeAmenities: {
              create: amenityIds.map((amenityId) => ({ amenityId })),
            },
            prices: { create: basePriceRow(basePrice) },
          },
          select: { roomTypeId: true },
        });
        ids.set(nameKey(input.name), created.roomTypeId);
      }
    }

    // Room types the workbook no longer has go, with their beds, amenities, prices and photos.
    for (const roomTypeId of byName.values()) {
      const images = await tx.roomTypeImage.findMany({
        where: { roomTypeId },
        select: { storageKey: true },
      });
      removedImages.push(...images.map((i) => i.storageKey));
      await tx.roomTypeBed.deleteMany({ where: { roomTypeId } });
      await tx.roomTypeAmenity.deleteMany({ where: { roomTypeId } });
      await tx.price.deleteMany({ where: { roomTypeId } });
      await tx.recommendation.deleteMany({ where: { roomTypeId } });
      await tx.roomType.delete({ where: { roomTypeId } });
    }

    await tx.room.createMany({
      data: parsed.rooms.flatMap((group) =>
        group.numbers.map((roomNumber) => ({
          roomTypeId: ids.get(nameKey(group.roomTypeName))!,
          roomNumber,
          floor: group.floor,
          notes: group.notes,
        })),
      ),
    });
  }

  /** Only a DRAFT hotel takes a workbook again: once submitted or on sale, edit it screen by screen. */
  private async assertDraft(
    hotelId: string,
    db: Pick<Prisma.TransactionClient, 'hotel' | 'bookingItem'> = this.prisma,
  ) {
    const hotel = await db.hotel.findUniqueOrThrow({
      where: { hotelId },
      select: { status: true },
    });
    if (hotel.status !== 'DRAFT') {
      throw new ConflictException({
        code: ErrorCode.HOTEL_STATUS_CONFLICT,
        message: `Only a DRAFT hotel can be imported again; this one is ${hotel.status}`,
      });
    }
    const booked = await db.bookingItem.count({
      where: { roomType: { hotelId } },
    });
    if (booked > 0) {
      throw new ConflictException({
        code: ErrorCode.HOTEL_STATUS_CONFLICT,
        message: 'The hotel has bookings; edit it screen by screen instead',
      });
    }
  }

  private async catalogIds(): Promise<CatalogIds> {
    const [amenities, bedTypes] = await Promise.all([
      this.prisma.amenity.findMany({ select: { amenityId: true, name: true } }),
      this.prisma.bedType.findMany({ select: { bedTypeId: true, name: true } }),
    ]);
    return {
      amenities: new Map(amenities.map((a) => [nameKey(a.name), a.amenityId])),
      bedTypes: new Map(bedTypes.map((b) => [nameKey(b.name), b.bedTypeId])),
    };
  }
}
