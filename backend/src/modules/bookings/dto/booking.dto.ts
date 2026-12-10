import {
  bookingLookupQuerySchema,
  cancelBookingSchema,
  changeRequestSchema,
  checkInSchema,
  checkOutSchema,
  createBookingSchema,
  disputeListQuerySchema,
  openDisputeSchema,
  resolveDisputeSchema,
  respondDisputeSchema,
  requestDisputeEvidenceSchema,
  supplementDisputeSchema,
  forwardRefundSchema,
  hotelBookingsQuerySchema,
  myBookingsQuerySchema,
  rejectChangeSchema,
  rejectRefundSchema,
  cancelForNoRoomSchema,
} from '@stayreco/shared';
import { zodDto } from '../../../common/pipes/validation';

export class CreateBookingDto extends zodDto(createBookingSchema) {}
export class CancelBookingDto extends zodDto(cancelBookingSchema) {}
export class MyBookingsQueryDto extends zodDto(myBookingsQuerySchema) {}
export class HotelBookingsQueryDto extends zodDto(hotelBookingsQuerySchema) {}
export class ForwardRefundDto extends zodDto(forwardRefundSchema) {}
export class RejectRefundDto extends zodDto(rejectRefundSchema) {}
export class CancelForNoRoomDto extends zodDto(cancelForNoRoomSchema) {}
export class BookingLookupQueryDto extends zodDto(bookingLookupQuerySchema) {}
export class CheckInDto extends zodDto(checkInSchema) {}
export class CheckOutDto extends zodDto(checkOutSchema) {}
export class ChangeRequestDto extends zodDto(changeRequestSchema) {}
export class RejectChangeDto extends zodDto(rejectChangeSchema) {}
export class OpenDisputeDto extends zodDto(openDisputeSchema) {}
export class RespondDisputeDto extends zodDto(respondDisputeSchema) {}
export class ResolveDisputeDto extends zodDto(resolveDisputeSchema) {}
export class DisputeListQueryDto extends zodDto(disputeListQuerySchema) {}
export class RequestDisputeEvidenceDto extends zodDto(
  requestDisputeEvidenceSchema,
) {}
export class SupplementDisputeDto extends zodDto(supplementDisputeSchema) {}
