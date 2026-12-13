import {
  Body,
  ConflictException,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  bookingResponseSchema,
  customerWalletResponseSchema,
  simulatePaymentQuerySchema,
} from '@stayreco/shared';
import { randomUUID } from 'crypto';
import {
  type AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { ApiData, ApiErrors } from '../../common/swagger/api-docs.decorators';
import { zodDto } from '../../common/pipes/validation';
import { UserRole } from '../../generated/prisma/client';
import { BookingsService } from '../bookings/bookings.service';
import { CustomerWalletService } from '../wallets/customer-wallet.service';
import { WalletTopUpDto } from '../wallets/dto/wallet.dto';
import { topUpContentFor, topUpKeyOf } from '../wallets/top-up-code';
import { DevOnly } from './dev-only.guard';
import { PaymentConfirmationService } from './payment-confirmation.service';

/** Start of the transaction id of a simulated payment, so nothing mistakes it for a SePay notification. */
export const SIMULATED_TRANSACTION_PREFIX = 'sim-';

class SimulatePaymentQueryDto extends zodDto(simulatePaymentQuerySchema) {}

@ApiTags('bookings')
@DevOnly()
@Controller()
export class DevPaymentsController {
  constructor(
    private readonly bookings: BookingsService,
    private readonly payments: PaymentConfirmationService,
    private readonly wallet: CustomerWalletService,
  ) {}

  @ApiOperation({
    summary: 'Pay a booking without a bank transfer (development only)',
    description:
      "Only when the backend runs with `PAYMENT_SIMULATOR=true` outside production; otherwise 404. Runs the same confirmation as a matching SePay transfer of exactly the booking total: the booking becomes `CONFIRMED`, the invoice `PAID`, the held nights `BOOKED`, and the hotel wallet receives the amount. With `amount` below the total it simulates a wallet top-up instead (W4): the amount goes to the customer's wallet, which pays the whole booking once it covers it, and the booking is answered as it is then (still `PENDING` while the wallet is short). For the customer who booked; a booking that is no longer `PENDING` answers `BOOKING_STATUS_CONFLICT`.",
  })
  @Roles(UserRole.CUSTOMER)
  @ApiData(bookingResponseSchema)
  @ApiErrors(
    ErrorCode.BOOKING_NOT_FOUND,
    ErrorCode.BOOKING_STATUS_CONFLICT,
    ErrorCode.VALIDATION_ERROR,
  )
  @Post('dev/bookings/:id/simulate-payment')
  @HttpCode(HttpStatus.OK)
  async simulate(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query() query: SimulatePaymentQueryDto,
  ) {
    const booking = await this.bookings.findOne(user, id);
    if (booking.status !== 'PENDING') throw notWaiting(booking.status);
    const result = await this.payments.confirm({
      code: booking.code,
      amount: Math.min(
        query.amount ?? booking.totalAmount,
        booking.totalAmount,
      ),
      transactionId: `${SIMULATED_TRANSACTION_PREFIX}${randomUUID()}`,
      paidAt: new Date(),
    });
    if (result.status !== 'CONFIRMED' && result.status !== 'TOPPED_UP') {
      throw notWaiting(booking.status);
    }
    return this.bookings.findOne(user, id);
  }

  @ApiOperation({
    summary: 'Top up my wallet without a bank transfer (development only)',
    description:
      'Only when the backend runs with `PAYMENT_SIMULATOR=true` outside production; otherwise 404. Runs the same credit as a SePay transfer of `amount` with the customer content `NAP…` (decision 2026-12-09), notification and email included, and answers the wallet afterwards.',
  })
  @Roles(UserRole.CUSTOMER)
  @ApiData(customerWalletResponseSchema)
  @ApiErrors(ErrorCode.VALIDATION_ERROR)
  @Post('dev/wallet/simulate-top-up')
  @HttpCode(HttpStatus.OK)
  async simulateTopUp(
    @CurrentUser() user: AuthUser,
    @Body() dto: WalletTopUpDto,
  ) {
    const content = topUpContentFor(user.accountId);
    await this.payments.topUpWallet({
      key: topUpKeyOf({ content })!,
      content,
      amount: dto.amount,
      transactionId: `${SIMULATED_TRANSACTION_PREFIX}${randomUUID()}`,
    });
    return this.wallet.balance(user.accountId);
  }
}

const notWaiting = (status: string) =>
  new ConflictException({
    code: ErrorCode.BOOKING_STATUS_CONFLICT,
    message: `The booking is ${status}, not waiting for payment`,
  });
