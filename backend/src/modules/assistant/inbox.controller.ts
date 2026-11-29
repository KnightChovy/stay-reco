import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  inboxConversationResponseSchema,
  inboxConversationSummaryResponseSchema,
  inboxCountResponseSchema,
  inboxQuerySchema,
  staffMessageSchema,
} from '@stayreco/shared';
import {
  type AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import {
  ReqMeta,
  type RequestMeta,
} from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { HotelAccessRequired } from '../../common/hotel-access/hotel-access.guard';
import { zodDto } from '../../common/pipes/validation';
import {
  ApiAccess,
  ApiData,
  ApiErrors,
  ApiPage,
} from '../../common/swagger/api-docs.decorators';
import { UserRole } from '../../generated/prisma/client';
import { InboxService } from './inbox.service';

class InboxQueryDto extends zodDto(inboxQuerySchema) {}
class StaffMessageDto extends zodDto(staffMessageSchema) {}

const WHO = 'The owner, or staff with `CUSTOMER_CARE` (others: 403).';

/** Unified Inbox of a hotel (SRS 3.8.1, UC40, UC41): the assistant chats about it, and taking one over. */
@ApiTags('inbox')
@Roles(UserRole.HOTEL_PARTNER, UserRole.HOTEL_STAFF)
@HotelAccessRequired('member')
@ApiAccess(WHO)
@Controller('hotels/:hotelId/inbox')
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @ApiOperation({
    summary: 'The hotel\x27s chats',
    description:
      'Every assistant chat about the hotel (a chat is about the hotel whose rooms, booking or cancellation it discussed, or whose staff it asked for). Those that asked for a person first, then the latest. `filter`: `waiting` (asked, nobody took it), `mine` (I answer), `ai` (the AI answers), `all`.',
  })
  @ApiPage(inboxConversationSummaryResponseSchema)
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Query() query: InboxQueryDto,
  ) {
    return this.inbox.list(user, hotelId, query);
  }

  @ApiOperation({ summary: 'Chats waiting for staff, and mine, for the badge' })
  @ApiData(inboxCountResponseSchema)
  @Get('count')
  count(@CurrentUser() user: AuthUser, @Param('hotelId') hotelId: string) {
    return this.inbox.count(user, hotelId);
  }

  @ApiOperation({
    summary: 'One chat',
    description:
      'The whole thread (customer, AI, staff, system), the customer\x27s contact, and the booking it is about, else the customer\x27s latest at this hotel.',
  })
  @ApiData(inboxConversationResponseSchema)
  @ApiErrors(ErrorCode.CONVERSATION_NOT_FOUND)
  @Get(':id')
  detail(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Param('id') id: string,
  ) {
    return this.inbox.detail(user, hotelId, id);
  }

  @ApiOperation({
    summary: 'Take a chat over',
    description:
      'The AI stops answering it; the customer sees who joined and the customer\x27s messages wait for you. Taken by someone else: 409.',
  })
  @ApiData(inboxConversationResponseSchema)
  @ApiErrors(
    ErrorCode.CONVERSATION_NOT_FOUND,
    ErrorCode.CONVERSATION_HANDLER_CONFLICT,
  )
  @Post(':id/take-over')
  @HttpCode(HttpStatus.OK)
  takeOver(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Param('id') id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inbox.takeOver(user, hotelId, id, meta);
  }

  @ApiOperation({
    summary: 'Write to the customer',
    description:
      'Only who took the chat over (else 409). Shown in the customer\x27s chat with your name; the customer is notified once per reply.',
  })
  @ApiData(inboxConversationResponseSchema, HttpStatus.CREATED)
  @ApiErrors(
    ErrorCode.CONVERSATION_NOT_FOUND,
    ErrorCode.CONVERSATION_HANDLER_CONFLICT,
  )
  @Post(':id/messages')
  send(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Param('id') id: string,
    @Body() dto: StaffMessageDto,
  ) {
    return this.inbox.send(user, hotelId, id, dto.content);
  }

  @ApiOperation({
    summary: 'Hand a chat back to the AI',
    description:
      'Only who took it over. The AI answers the next message, with your replies in its history.',
  })
  @ApiData(inboxConversationResponseSchema)
  @ApiErrors(
    ErrorCode.CONVERSATION_NOT_FOUND,
    ErrorCode.CONVERSATION_HANDLER_CONFLICT,
  )
  @Post(':id/hand-back')
  @HttpCode(HttpStatus.OK)
  handBack(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Param('id') id: string,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.inbox.handBack(user, hotelId, id, meta);
  }
}
