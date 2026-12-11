import {
  Controller,
  Get,
  Patch,
  Post,
  Param,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@Controller('notifications')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class NotificationsController {
  constructor(private readonly service: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List in-app notifications for the signed-in user' })
  list(@Request() req: { user: { id: string } }) {
    return this.service.listForUser(req.user.id);
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Mark all notifications as read' })
  markAllRead(@Request() req: { user: { id: string } }) {
    return this.service.markAllRead(req.user.id);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark a notification as read' })
  markRead(@Request() req: { user: { id: string } }, @Param('id') id: string) {
    return this.service.markRead(id, req.user.id);
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send a test email notification to the signed-in user' })
  async sendTest(@Request() req: { user: { id: string; email: string; name: string } }) {
    await this.service.createInApp(
      req.user.id,
      'Notification Test',
      'Your in-app and email notifications are working.',
      '/dashboard',
    );
    return this.service.sendEmail(
      req.user.email,
      'Healthians Notification Test',
      `<p>Hi ${req.user.name}, your Healthians email notifications are working.</p>`,
      `Hi ${req.user.name}, your Healthians email notifications are working.`,
    );
  }
}
