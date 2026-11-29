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
  assistantMessageResponseSchema,
  hotelConversationResponseSchema,
  hotelConversationSummaryResponseSchema,
} from '@stayreco/shared';
import {
  type AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { HotelAccessRequired } from '../../common/hotel-access/hotel-access.guard';
import {
  ApiData,
  ApiErrors,
  ApiPage,
} from '../../common/swagger/api-docs.decorators';
import { StaffPermission } from '../../generated/prisma/client';
import {
  HotelConversationListQueryDto,
  StaffMessageDto,
} from './dto/assistant.dto';
import { HandoffService } from './handoff.service';

const ANSWERING =
  ' Staff with `CUSTOMER_CARE` only: the owner reads the inbox but does not answer (403).';

/**
 * The staff inbox: conversations customers or the assistant handed to the hotel (decision C6). The owner and staff
 * with `CUSTOMER_CARE` read it; only staff answer.
 */
@ApiTags('assistant')
@HotelAccessRequired('member', { permission: StaffPermission.CUSTOMER_CARE })
@Controller('hotels/:hotelId/conversations')
export class HotelConversationsController {
  constructor(private readonly handoff: HandoffService) {}

  @ApiOperation({
    summary: 'The hotel’s inbox',
    description:
      '`tab`: `waiting` (handed over, nobody has taken it; the default), `mine` (taken by me), `handling` (taken by anyone), `closed`. Newest activity first. `awaitingReply` marks the ones where the customer waits for an answer; `reason` is why it was handed over. Poll it (every ~5 s) while the page is open; `meta.total` of `waiting` is the badge.',
  })
  @ApiPage(hotelConversationSummaryResponseSchema)
  @Get()
  list(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Query() query: HotelConversationListQueryDto,
  ) {
    return this.handoff.list(user, hotelId, query);
  }

  @ApiOperation({
    summary: 'One conversation of the inbox',
    description:
      'Every message, the assistant’s part before the hand-over included, oldest first. Only a conversation handed to this hotel (or closed by it); a conversation given back to the assistant leaves the inbox.',
  })
  @ApiData(hotelConversationResponseSchema)
  @ApiErrors(ErrorCode.CONVERSATION_NOT_FOUND)
  @Get(':id')
  get(@Param('hotelId') hotelId: string, @Param('id') id: string) {
    return this.handoff.get(hotelId, id);
  }

  @ApiOperation({
    summary: 'Take a waiting conversation',
    description:
      'Makes me the one answering it; the customer reads "<name> đang hỗ trợ bạn". Two staff at once: one wins, the other gets `CONVERSATION_STATUS_CONFLICT`.' +
      ANSWERING,
  })
  @ApiData(hotelConversationResponseSchema)
  @ApiErrors(
    ErrorCode.CONVERSATION_NOT_FOUND,
    ErrorCode.CONVERSATION_STATUS_CONFLICT,
  )
  @Post(':id/take-over')
  @HttpCode(HttpStatus.OK)
  takeOver(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Param('id') id: string,
  ) {
    return this.handoff.takeOver(user, hotelId, id);
  }

  @ApiOperation({
    summary: 'Answer the customer',
    description:
      'Only the staff member who took it (`CONVERSATION_STATUS_CONFLICT` otherwise). Stored as a `STAFF` message with my name as `author`; the customer gets an in-app notification.' +
      ANSWERING,
  })
  @ApiData(assistantMessageResponseSchema, HttpStatus.CREATED)
  @ApiErrors(
    ErrorCode.CONVERSATION_NOT_FOUND,
    ErrorCode.CONVERSATION_STATUS_CONFLICT,
  )
  @Post(':id/messages')
  reply(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Param('id') id: string,
    @Body() dto: StaffMessageDto,
  ) {
    return this.handoff.reply(user, hotelId, id, dto);
  }

  @ApiOperation({
    summary: 'Give the conversation back to the assistant',
    description:
      'Only the staff member who took it. The conversation is `OPEN` again, the assistant answers the next message, and it leaves the inbox until it is handed over again.' +
      ANSWERING,
  })
  @ApiData(hotelConversationResponseSchema)
  @ApiErrors(
    ErrorCode.CONVERSATION_NOT_FOUND,
    ErrorCode.CONVERSATION_STATUS_CONFLICT,
  )
  @Post(':id/release')
  @HttpCode(HttpStatus.OK)
  release(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Param('id') id: string,
  ) {
    return this.handoff.release(user, hotelId, id);
  }

  @ApiOperation({
    summary: 'End the conversation',
    description:
      'The staff member who took it, or anyone while nobody has. `CLOSED`: the customer is told and starts a new conversation to write again.' +
      ANSWERING,
  })
  @ApiData(hotelConversationResponseSchema)
  @ApiErrors(
    ErrorCode.CONVERSATION_NOT_FOUND,
    ErrorCode.CONVERSATION_STATUS_CONFLICT,
  )
  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  close(
    @CurrentUser() user: AuthUser,
    @Param('hotelId') hotelId: string,
    @Param('id') id: string,
  ) {
    return this.handoff.close(user, hotelId, id);
  }
}
