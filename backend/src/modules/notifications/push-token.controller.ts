import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Put,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { pushTokenSchema } from '@stayreco/shared';
import {
  type AuthUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator';
import { ErrorCode } from '../../common/errors/error-code';
import { zodDto } from '../../common/pipes/validation';
import { ApiErrors } from '../../common/swagger/api-docs.decorators';
import { NotificationsService } from './notifications.service';

class PushTokenDto extends zodDto(pushTokenSchema) {}

/** The phone of the signed-in session, for push notifications (every role that uses the mobile app). */
@ApiTags('notifications')
@Controller('me/push-token')
export class PushTokenController {
  constructor(private readonly notifications: NotificationsService) {}

  @ApiOperation({
    summary: 'Receive my notifications on this phone',
    description:
      'Send the Expo push token after signing in and whenever it changes (`Notifications.getExpoPushTokenAsync()`). It is kept on this signed-in session: every new notification of the account is then pushed to the phone, with `data.link` (the app path to open), `data.type` and `data.notificationId`. Signing out, or the session being revoked, stops the pushes. A phone belongs to the session that registered it last.',
  })
  @ApiErrors(ErrorCode.VALIDATION_ERROR)
  @Put()
  @HttpCode(HttpStatus.NO_CONTENT)
  register(@CurrentUser() user: AuthUser, @Body() dto: PushTokenDto) {
    return this.notifications.setPushToken(user, dto.token);
  }

  @ApiOperation({
    summary: 'Stop the pushes to this phone',
    description:
      'For a switch "notifications off" in the app; signing out needs no call. The in-app notifications are kept.',
  })
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  unregister(@CurrentUser() user: AuthUser) {
    return this.notifications.clearPushToken(user);
  }
}
