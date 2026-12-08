import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ROOMS_BULK_MAX, roomResponseSchema, z } from '@stayreco/shared';
import {
  type AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import {
  ReqMeta,
  type RequestMeta,
} from '../../common/decorators/request-meta.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { HotelAccessRequired } from '../../common/hotel-access/hotel-access.guard';
import {
  ApiAccess,
  ApiData,
  ApiErrors,
  ApiHotelAccess,
  ApiPage,
} from '../../common/swagger/api-docs.decorators';
import {
  CreateRoomDto,
  CreateRoomsBulkDto,
  LockRoomDto,
  RoomListQueryDto,
  UpdateRoomDto,
} from './dto/room.dto';
import { RoomsService } from './rooms.service';

/** Who may lock and unlock rooms (decision 2026-12-06); the same rule as the front-desk routes. */
const FRONT_DESK_ACCESS =
  'The owner (not while suspended: `PARTNER_SUSPENDED`) or staff with `FRONT_DESK`; other staff get `FORBIDDEN`';

@ApiTags('rooms')
@Controller()
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @HotelAccessRequired('member')
  @ApiOperation({
    summary: "List the hotel's physical rooms",
    description:
      '`search` matches the room number literally. Room numbers sort in natural order (9, 101, 1001).',
  })
  @ApiPage(roomResponseSchema)
  @Get('hotels/:hotelId/rooms')
  list(@Param('hotelId') hotelId: string, @Query() query: RoomListQueryDto) {
    return this.rooms.list(hotelId, query);
  }

  @HotelAccessRequired('owner')
  @ApiOperation({
    summary: 'Create a physical room',
    description:
      'Needs the room config first; the room count cannot exceed `totalRooms`. Room numbers are unique per hotel, case-insensitive.',
  })
  @ApiData(roomResponseSchema, HttpStatus.CREATED)
  @ApiErrors(
    ErrorCode.ROOM_TYPE_NOT_FOUND,
    ErrorCode.ROOM_LIMIT_REACHED,
    ErrorCode.ROOM_NUMBER_TAKEN,
  )
  @Post('hotels/:hotelId/rooms')
  create(@Param('hotelId') hotelId: string, @Body() dto: CreateRoomDto) {
    return this.rooms.create(hotelId, dto);
  }

  @HotelAccessRequired('owner')
  @ApiOperation({
    summary: 'Create many rooms of one room type at once',
    description: `\`rooms\` names them, ranges allowed: \`"101-120, 125"\`, \`"A01-A05"\` (a leading 0 keeps the width), separated by commas, semicolons or new lines; at most ${ROOMS_BULK_MAX}. \`floor\` and \`notes\` go on every room. Same rules as one room at a time, and all of them or none: a range going down or a number written twice is \`400 VALIDATION_ERROR\` on \`rooms\`; more than \`totalRooms\` in all is \`ROOM_LIMIT_REACHED\`; numbers the hotel already has are \`ROOM_NUMBER_TAKEN\` with every one of them in \`details[0].message\`. Answers the rooms created, in room-number order.`,
  })
  @ApiData(z.array(roomResponseSchema), HttpStatus.CREATED)
  @ApiErrors(
    ErrorCode.ROOM_TYPE_NOT_FOUND,
    ErrorCode.ROOM_LIMIT_REACHED,
    ErrorCode.ROOM_NUMBER_TAKEN,
  )
  @Post('hotels/:hotelId/rooms/bulk')
  createMany(
    @Param('hotelId') hotelId: string,
    @Body() dto: CreateRoomsBulkDto,
  ) {
    return this.rooms.createMany(hotelId, dto);
  }

  @ApiOperation({
    summary: 'Update a room (number, floor, type, notes; not the status)',
  })
  @ApiHotelAccess('owner', ErrorCode.ROOM_NOT_FOUND)
  @ApiData(roomResponseSchema)
  @ApiErrors(ErrorCode.ROOM_TYPE_NOT_FOUND, ErrorCode.ROOM_NUMBER_TAKEN)
  @Patch('rooms/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateRoomDto,
  ) {
    return this.rooms.update(user, id, dto);
  }

  @ApiHotelAccess('member', ErrorCode.ROOM_NOT_FOUND)
  @ApiAccess(FRONT_DESK_ACCESS)
  @ApiOperation({
    summary: 'Lock a room for maintenance (status MAINTENANCE)',
    description:
      'A room with a guest (`OCCUPIED`) cannot be locked. The nights booked or held on the room from today on move to other rooms of its type that are free that night (one room for the whole stay when possible). When some night has no other room, nothing changes and `ROOM_LOCK_SHORTAGE` lists the nights and booking codes in `details`; send `force: true` to lock anyway (a real breakdown): those nights stay on the locked room and appear in the action item `BOOKINGS_SHORT_OF_ROOMS` until a room of the type is free for them (the room unlocked, another stay cancelled); the front desk gives that room at check-in. Written to the audit log with the reason, the moves and the accepted shortage.',
  })
  @ApiData(roomResponseSchema)
  @ApiErrors(
    ErrorCode.FORBIDDEN,
    ErrorCode.PARTNER_SUSPENDED,
    ErrorCode.ROOM_NOT_LOCKABLE,
    ErrorCode.ROOM_LOCK_SHORTAGE,
  )
  @Post('rooms/:id/lock')
  @HttpCode(HttpStatus.OK)
  lock(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: LockRoomDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.rooms.lock(user, id, dto, meta);
  }

  @ApiOperation({ summary: 'Unlock a locked room (status AVAILABLE)' })
  @ApiHotelAccess('member', ErrorCode.ROOM_NOT_FOUND)
  @ApiAccess(FRONT_DESK_ACCESS)
  @ApiData(roomResponseSchema)
  @ApiErrors(
    ErrorCode.FORBIDDEN,
    ErrorCode.PARTNER_SUSPENDED,
    ErrorCode.ROOM_NOT_LOCKABLE,
  )
  @Post('rooms/:id/unlock')
  @HttpCode(HttpStatus.OK)
  unlock(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.rooms.unlock(user, id, meta);
  }
}
