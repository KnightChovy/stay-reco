import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AlertListQuery,
  AlertSettings,
  HotelAlert,
} from '@stayreco/shared';
import type { AuthUser } from '../../common/decorators/current-user.decorator';
import type { RequestMeta } from '../../common/decorators/request-meta.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { Paginated } from '../../common/http/api-response';
import { pageArgs } from '../../common/http/pagination';
import {
  HotelAccessService,
  isUuid,
} from '../../common/hotel-access/hotel-access.service';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction } from '../audit/audit.service';

const alertNotFound = () =>
  new NotFoundException({
    code: ErrorCode.ALERT_NOT_FOUND,
    message: 'Alert not found',
  });
const statusConflict = (message: string) =>
  new ConflictException({ code: ErrorCode.ALERT_STATUS_CONFLICT, message });

const alertInclude = {
  takenBy: { select: { userAccountId: true, fullName: true } },
  resolvedBy: { select: { userAccountId: true, fullName: true } },
} satisfies Prisma.HotelAlertInclude;
type AlertRow = Prisma.HotelAlertGetPayload<{ include: typeof alertInclude }>;

const person = (p: { userAccountId: string; fullName: string } | null) =>
  p ? { id: p.userAccountId, name: p.fullName } : null;

function toAlert(a: AlertRow): HotelAlert {
  return {
    id: a.alertId,
    hotelId: a.hotelId,
    type: a.type,
    severity: a.severity,
    title: a.title,
    evidence: (a.evidence ?? {}) as Record<string, unknown>,
    status: a.status,
    takenBy: person(a.takenBy),
    takenAt: a.takenAt?.toISOString() ?? null,
    resolvedBy: person(a.resolvedBy),
    resolvedAt: a.resolvedAt?.toISOString() ?? null,
    resolutionNote: a.resolutionNote,
    createdAt: a.createdAt.toISOString(),
  };
}

const SEVERITY_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;

/**
 * The alerts list of a hotel (SRS 3.8.4, UC42): the owner and staff with BOOKING or CUSTOMER_CARE see the queue, take
 * an alert, and close it with a resolution note. The owner sets the review rating that raises one.
 */
@Injectable()
export class AlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: HotelAccessService,
  ) {}

  /** Owner, or staff with BOOKING or CUSTOMER_CARE; others get 403 and outsiders 404. */
  private async assertHandler(
    user: AuthUser,
    hotelId: string | null | undefined,
    notFound: () => Error = alertNotFound,
  ) {
    const access = await this.access.assertResource(
      user,
      hotelId,
      'member',
      notFound,
    );
    if (
      access.role === 'STAFF' &&
      !access.permissions.some((p) => p === 'BOOKING' || p === 'CUSTOMER_CARE')
    ) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message:
          'Alerts are for the owner and staff with BOOKING or CUSTOMER_CARE',
      });
    }
    return access;
  }

  /** Newest first within status; the active list puts the severe ones on top. */
  async list(
    user: AuthUser,
    hotelId: string,
    query: AlertListQuery,
  ): Promise<Paginated<HotelAlert>> {
    await this.assertHandler(user, hotelId);
    const where: Prisma.HotelAlertWhereInput = {
      hotelId,
      status:
        query.status === 'ACTIVE'
          ? { in: ['OPEN', 'IN_PROGRESS'] }
          : query.status,
    };
    const [rows, total] = await Promise.all([
      this.prisma.hotelAlert.findMany({
        where,
        include: alertInclude,
        orderBy: { createdAt: 'desc' },
        ...pageArgs(query),
      }),
      this.prisma.hotelAlert.count({ where }),
    ]);
    const alerts = rows.map(toAlert);
    if (query.status === 'ACTIVE') {
      alerts.sort(
        (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
      );
    }
    return Paginated.of(alerts, { ...query, total });
  }

  private async load(alertId: string) {
    const row = isUuid(alertId)
      ? await this.prisma.hotelAlert.findUnique({
          where: { alertId },
          include: alertInclude,
        })
      : null;
    return row;
  }

  /** OPEN → IN_PROGRESS, taken by the caller. Conditional: two people taking it at once, one wins. */
  async take(
    user: AuthUser,
    alertId: string,
    meta: RequestMeta = {},
  ): Promise<HotelAlert> {
    const row = await this.load(alertId);
    await this.assertHandler(user, row?.hotelId);
    const { count } = await this.prisma.hotelAlert.updateMany({
      where: { alertId, status: 'OPEN' },
      data: {
        status: 'IN_PROGRESS',
        takenById: user.accountId,
        takenAt: new Date(),
      },
    });
    if (!count) throw statusConflict('The alert is not open any more');
    await this.log(AuditAction.ALERT_TAKEN, user, alertId, meta, {});
    return toAlert((await this.load(alertId))!);
  }

  /**
   * Closes the alert with what was found and done. An open one is taken and closed at once; one taken by someone else
   * stays theirs to close.
   */
  async resolve(
    user: AuthUser,
    alertId: string,
    note: string,
    meta: RequestMeta = {},
  ): Promise<HotelAlert> {
    const row = await this.load(alertId);
    await this.assertHandler(user, row?.hotelId);
    const now = new Date();
    const { count } = await this.prisma.hotelAlert.updateMany({
      where: {
        alertId,
        OR: [
          { status: 'OPEN' },
          { status: 'IN_PROGRESS', takenById: user.accountId },
        ],
      },
      data: {
        status: 'RESOLVED',
        resolvedById: user.accountId,
        resolvedAt: now,
        resolutionNote: note,
        ...(row!.status === 'OPEN' && {
          takenById: user.accountId,
          takenAt: now,
        }),
      },
    });
    if (!count) {
      throw statusConflict(
        row!.status === 'RESOLVED'
          ? 'The alert is already closed'
          : 'Someone else took this alert',
      );
    }
    await this.log(AuditAction.ALERT_RESOLVED, user, alertId, meta, { note });
    return toAlert((await this.load(alertId))!);
  }

  async settings(user: AuthUser, hotelId: string): Promise<AlertSettings> {
    await this.assertHandler(user, hotelId);
    const [hotel, counts] = await Promise.all([
      this.prisma.hotel.findUniqueOrThrow({
        where: { hotelId },
        select: { alertRatingThreshold: true },
      }),
      this.prisma.hotelAlert.groupBy({
        by: ['status'],
        where: { hotelId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
        _count: true,
      }),
    ]);
    const of = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
    return {
      ratingThreshold: hotel.alertRatingThreshold.toNumber(),
      open: of('OPEN'),
      inProgress: of('IN_PROGRESS'),
    };
  }

  /** The owner sets the rating below which a new review raises an alert. */
  async updateSettings(
    user: AuthUser,
    hotelId: string,
    ratingThreshold: number,
    meta: RequestMeta = {},
  ): Promise<AlertSettings> {
    await this.access.assert(user, hotelId, 'owner');
    await this.prisma.hotel.update({
      where: { hotelId },
      data: { alertRatingThreshold: ratingThreshold },
    });
    await this.prisma.auditLog.create({
      data: {
        action: AuditAction.ALERT_SETTINGS_UPDATED,
        hotelPartnerId: user.accountId,
        entityType: 'hotel',
        entityId: hotelId,
        newValue: JSON.stringify({ ratingThreshold }),
        ipAddress: meta.ip,
      },
    });
    return this.settings(user, hotelId);
  }

  private log(
    action: AuditAction,
    user: AuthUser,
    alertId: string,
    meta: RequestMeta,
    value: Record<string, unknown>,
  ) {
    return this.prisma.auditLog.create({
      data: {
        action,
        ...(user.role === 'HOTEL_STAFF'
          ? { hotelStaffId: user.accountId }
          : { hotelPartnerId: user.accountId }),
        entityType: 'hotel_alert',
        entityId: alertId,
        newValue: JSON.stringify(value),
        ipAddress: meta.ip,
      },
    });
  }
}
