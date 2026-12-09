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
  customerWalletResponseSchema,
  walletTopUpResponseSchema,
  walletTransactionResponseSchema,
} from '@stayreco/shared';
import {
  type AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import {
  ApiData,
  ApiErrors,
  ApiPage,
} from '../../common/swagger/api-docs.decorators';
import { UserRole } from '../../generated/prisma/client';
import { CustomerWalletService } from './customer-wallet.service';
import {
  WalletTopUpDto,
  WalletTransactionListQueryDto,
} from './dto/wallet.dto';
import { WalletPaymentService } from './wallet-payment.service';

/**
 * The customer's own wallet: filled by refunds, by top-ups for a booking (W4) and by free top-ups (2026-12-09), spent on
 * a whole booking, never withdrawn (money-rules §5).
 */
@ApiTags('wallet')
@Controller()
export class CustomerWalletController {
  constructor(
    private readonly wallet: CustomerWalletService,
    private readonly payment: WalletPaymentService,
  ) {}

  @ApiOperation({
    summary: 'My wallet balance',
    description:
      'A customer whose wallet never moved reads 0 rather than an error. `balanceAvailable` is what a booking can be paid from; `balancePending` is always 0 for a customer today.',
  })
  @ApiData(customerWalletResponseSchema)
  @Roles(UserRole.CUSTOMER)
  @Get('me/wallet')
  balance(@CurrentUser() user: AuthUser) {
    return this.wallet.balance(user.accountId);
  }

  @ApiOperation({
    summary: 'My wallet movements, newest first',
    description:
      '`type` may be repeated; `from` / `to` are Vietnam dates, each optional and inclusive. `amount` is signed: a refund or a top-up (`TOPUP`) credits it, paying for a booking debits it.',
  })
  @ApiPage(walletTransactionResponseSchema)
  @Roles(UserRole.CUSTOMER)
  @Get('me/wallet/transactions')
  transactions(
    @CurrentUser() user: AuthUser,
    @Query() query: WalletTransactionListQueryDto,
  ) {
    return this.wallet.transactions(user.accountId, query);
  }

  @ApiOperation({
    summary: 'Top up my wallet',
    description:
      'Decision 2026-12-09. `amount` is a whole number of dong from 10,000 to 50,000,000. Answers the platform account and a VietQR image with the amount and the content filled in; the content is `NAP` and 12 characters of the account, the same every time. Nothing is stored: when SePay reports a transfer with that content, the wallet is credited what actually arrived (`TOPUP`), and the customer gets a notification and an email. The money pays bookings (`pay-with-wallet`) but is **never withdrawn** to a bank account: tell the customer before they transfer.',
  })
  @ApiData(walletTopUpResponseSchema)
  @ApiErrors(ErrorCode.VALIDATION_ERROR)
  @Roles(UserRole.CUSTOMER)
  @Post('me/wallet/top-up')
  @HttpCode(HttpStatus.OK)
  topUp(@CurrentUser() user: AuthUser, @Body() dto: WalletTopUpDto) {
    return this.wallet.topUp(user.accountId, dto);
  }

  @ApiOperation({
    summary: 'Pay a booking from my wallet',
    description:
      'All or nothing: the balance must cover the **whole** booking, otherwise `WALLET_INSUFFICIENT` answers with the balance and the total and the customer pays by transfer instead, either the whole total or only the shortfall (`payment.walletTopUp`, W4), after which the wallet pays the booking by itself. The booking is confirmed at once, with no transfer and no 15-minute wait, and the confirmation email is sent as usual. Only a booking still waiting for payment; any other status answers `BOOKING_STATUS_CONFLICT`.',
  })
  @ApiErrors(
    ErrorCode.BOOKING_NOT_FOUND,
    ErrorCode.BOOKING_STATUS_CONFLICT,
    ErrorCode.WALLET_INSUFFICIENT,
  )
  @Roles(UserRole.CUSTOMER)
  @Post('bookings/:id/pay-with-wallet')
  @HttpCode(HttpStatus.NO_CONTENT)
  pay(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.payment.pay(user.accountId, id);
  }
}
