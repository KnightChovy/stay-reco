import {
  assistantFeedbackSchema,
  confirmBookingProposalSchema,
  escalateConversationSchema,
  hotelConversationListQuerySchema,
  sendAssistantMessageSchema,
  staffMessageSchema,
} from '@stayreco/shared';
import { zodDto } from '../../../common/pipes/validation';

export class SendAssistantMessageDto extends zodDto(
  sendAssistantMessageSchema,
) {}
export class ConfirmBookingProposalDto extends zodDto(
  confirmBookingProposalSchema,
) {}
export class AssistantFeedbackDto extends zodDto(assistantFeedbackSchema) {}
export class EscalateConversationDto extends zodDto(
  escalateConversationSchema,
) {}
export class StaffMessageDto extends zodDto(staffMessageSchema) {}
export class HotelConversationListQueryDto extends zodDto(
  hotelConversationListQuerySchema,
) {}
