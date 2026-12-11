import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { HealthProfileService } from './health-profile.service';
import { CreateHealthProfileDto, VerifyPinDto } from './dto/create-health-profile.dto';
import { LifeStageWizardDto } from './dto/life-stage-wizard.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RateLimitGuard } from '../../common/guards/rate-limit.guard';

@ApiTags('health-profile')
@Controller('health-profile')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class HealthProfileController {
  constructor(private readonly service: HealthProfileService) {}

  @Get()
  @ApiOperation({ summary: 'Get current user\'s health profile' })
  async getProfile(@Request() req: { user: { id: string } }) {
    return this.service.getProfile(req.user.id);
  }

  @Post()
  @ApiOperation({ summary: 'Create or update health profile' })
  async createOrUpdateProfile(
    @Request() req: { user: { id: string } },
    @Body() dto: CreateHealthProfileDto,
  ) {
    return this.service.createOrUpdateProfile(req.user.id, dto);
  }

  @Post('verify-pin')
  @UseGuards(RateLimitGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify privacy PIN for viewing sensitive reports' })
  async verifyPin(@Request() req: { user: { id: string } }, @Body() dto: VerifyPinDto) {
    return this.service.verifyPin(req.user.id, dto.pin);
  }

  @Post('wizard')
  @ApiOperation({ summary: 'Process life-stage wizard step' })
  async processWizard(
    @Request() req: { user: { id: string } },
    @Body() dto: LifeStageWizardDto,
  ) {
    return this.service.processWizard(req.user.id, dto);
  }

  @Get('recommendations')
  @ApiOperation({ summary: 'Get personalized package recommendations' })
  async getRecommendations(@Request() req: { user: { id: string } }) {
    return this.service.getRecommendations(req.user.id);
  }

  @Post('calculate-cycle-day')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Calculate cycle day from LMP' })
  async calculateCycleDay(
    @Request() req: { user: { id: string } },
    @Body() body: { lastMenstrualDate: string; cycleLength?: number },
  ) {
    return this.service.calculateCycleDay(req.user.id, body.lastMenstrualDate, body.cycleLength);
  }
}
