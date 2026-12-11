import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateBookingDto, ConfirmPaymentDto } from './dto/create-booking.dto';
import { CalculateCycleDayDto } from './dto/calculate-cycle-day.dto';
import {
  calculateCycleDay,
  getCyclePhase,
  parseCycleGuidance,
  evaluateBiomarkerSuitability,
  DEFAULT_BIOMARKER_GUIDANCE,
  isBiomarkerOptimalForDay,
} from '../../common/utils/cycle.util';

@Injectable()
export class BookingService {
  constructor(
    private prisma: PrismaService,
    @Optional() private notifications?: NotificationsService,
  ) {}

  async createBooking(userId: string, dto: CreateBookingDto) {
    const pkg = await this.prisma.testPackage.findUnique({ where: { code: dto.packageCode } });
    if (!pkg || !pkg.isActive) throw new NotFoundException('Package not found');

    // Verify targetUserId is either self or a managed family member
    const effectiveUserId = dto.targetUserId && dto.targetUserId !== userId ? dto.targetUserId : userId;
    if (effectiveUserId !== userId) {
      const link = await this.prisma.familyMember.findUnique({
        where: { ownerId_memberId: { ownerId: userId, memberId: effectiveUserId } },
      });
      if (!link || !link.canManage) {
        throw new ForbiddenException('You do not have permission to book for this family member');
      }
    }

    // Verify address belongs to user if provided
    let resolvedAddressId: string | undefined;
    if (dto.addressId) {
      const address = await this.prisma.address.findFirst({
        where: { id: dto.addressId, userId },
      });
      if (!address) {
        throw new NotFoundException('Selected collection address not found');
      }
      resolvedAddressId = address.id;
    }

    const profile = await this.prisma.userHealthProfile.findUnique({
      where: { userId: effectiveUserId },
    });

    const guidance = parseCycleGuidance(pkg.cycleDayGuidance);
    let cycleDayAtBooking: number | null = null;
    let optimalWindow = false;

    if (dto.preferredDate && profile?.lastMenstrualDate) {
      cycleDayAtBooking = calculateCycleDay(
        profile.lastMenstrualDate,
        profile.cycleLength || 28,
        new Date(dto.preferredDate),
      );
      optimalWindow = evaluateBiomarkerSuitability(
        pkg.biomarkers,
        guidance,
        cycleDayAtBooking,
      ).isOptimalWindow;
    }

    const slotNote = dto.preferredTimeSlot ? `Time slot: ${dto.preferredTimeSlot}` : null;
    const combinedNotes = [dto.notes?.trim(), slotNote].filter(Boolean).join('\n') || null;

    const booking = await this.prisma.booking.create({
      data: {
        userId,
        packageId: pkg.id,
        targetUserId: effectiveUserId !== userId ? effectiveUserId : null,
        scheduledAt: dto.preferredDate ? new Date(dto.preferredDate) : null,
        addressId: resolvedAddressId,
        totalAmount: pkg.discountedPrice ?? pkg.basePrice,
        cycleDayAtBooking: cycleDayAtBooking ?? undefined,
        optimalWindow,
        healthProfileId: profile?.id,
        notes: combinedNotes,
      },
      include: { pkg: true, address: true, user: { select: { email: true, name: true } } },
    });

    if (booking.user?.email) {
      void this.notifications?.sendBookingConfirmationEmail({
        userId,
        to: booking.user.email,
        name: booking.user.name,
        bookingId: booking.id,
        packageName: pkg.name,
        scheduledAt: booking.scheduledAt,
        isSensitive: pkg.isSensitive,
        requiresFasting: pkg.requiresFasting,
        paid: false,
      });
    }

    return booking;
  }

  async getBooking(id: string, userId: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id, userId },
      include: { pkg: true, address: true, labInterpretation: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  async getUserBookings(userId: string) {
    return this.prisma.booking.findMany({
      where: { userId },
      include: { pkg: true, address: true, labInterpretation: { select: { id: true, reportId: true, receivedAt: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async cancelBooking(id: string, userId: string) {
    const booking = await this.prisma.booking.findFirst({ where: { id, userId } });
    if (!booking) throw new NotFoundException('Booking not found');
    if (['COMPLETED', 'CANCELLED'].includes(booking.status)) {
      throw new BadRequestException('Cannot cancel this booking');
    }
    const cancelled = await this.prisma.booking.update({
      where: { id },
      data: { status: 'CANCELLED' },
      include: { pkg: true, user: { select: { email: true, name: true } } },
    });

    if (cancelled.user?.email) {
      void this.notifications?.sendBookingCancelledEmail({
        userId,
        to: cancelled.user.email,
        name: cancelled.user.name,
        bookingId: cancelled.id,
      });
    }

    return cancelled;
  }

  async rescheduleBooking(id: string, userId: string, newDate: string, newTimeSlot: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id, userId },
      include: { pkg: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (['COMPLETED', 'CANCELLED'].includes(booking.status)) {
      throw new BadRequestException('Cannot reschedule a completed or cancelled booking');
    }

    const profile = await this.prisma.userHealthProfile.findUnique({
      where: { userId: booking.targetUserId || userId },
    });
    let cycleDayAtBooking = booking.cycleDayAtBooking;
    let optimalWindow = booking.optimalWindow;

    if (profile?.lastMenstrualDate) {
      cycleDayAtBooking = calculateCycleDay(
        profile.lastMenstrualDate,
        profile.cycleLength || 28,
        new Date(newDate),
      );
      optimalWindow = evaluateBiomarkerSuitability(
        booking.pkg.biomarkers,
        parseCycleGuidance(booking.pkg.cycleDayGuidance),
        cycleDayAtBooking,
      ).isOptimalWindow;
    }

    const cleanedNotes = (booking.notes || '')
      .split('\n')
      .filter((line) => !line.startsWith('Rescheduled to ') && !line.startsWith('Time slot: '))
      .concat(`Time slot: ${newTimeSlot}`, `Rescheduled to ${newDate} ${newTimeSlot}`)
      .filter(Boolean)
      .join('\n');

    const updated = await this.prisma.booking.update({
      where: { id },
      data: {
        scheduledAt: new Date(newDate),
        cycleDayAtBooking: cycleDayAtBooking ?? undefined,
        optimalWindow,
        notes: cleanedNotes,
      },
      include: { pkg: true, address: true, user: { select: { email: true, name: true } } },
    });

    if (updated.user?.email) {
      void this.notifications?.sendBookingRescheduledEmail({
        userId,
        to: updated.user.email,
        name: updated.user.name,
        bookingId: updated.id,
        newDate,
        newTimeSlot,
      });
    }

    return updated;
  }

  async confirmPayment(id: string, userId: string, dto: ConfirmPaymentDto) {
    const booking = await this.prisma.booking.findFirst({ where: { id, userId } });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.status === 'CANCELLED') {
      throw new BadRequestException('Cannot pay for a cancelled booking');
    }

    // Verify gateway HMAC signature when RAZORPAY_KEY_SECRET is configured
    const gatewaySecret = process.env.RAZORPAY_KEY_SECRET;
    if (gatewaySecret) {
      if (!dto.orderId || !dto.paymentId || !dto.signature) {
        throw new BadRequestException('Payment verification fields (orderId, paymentId, signature) are required');
      }
      const expected = createHmac('sha256', gatewaySecret)
        .update(`${dto.orderId}|${dto.paymentId}`)
        .digest('hex');
      const sigBuf = Buffer.from(dto.signature, 'utf8');
      const expBuf = Buffer.from(expected, 'utf8');
      if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
        throw new BadRequestException('Invalid payment signature');
      }
    }

    const paidBooking = await this.prisma.booking.update({
      where: { id },
      data: {
        paymentStatus: 'PAID',
        paymentId: dto.paymentId || `pay_${Date.now()}`,
        status: booking.status === 'PENDING' ? 'CONFIRMED' : booking.status,
      },
      include: { pkg: true, address: true, user: { select: { email: true, name: true } } },
    });

    if (paidBooking.user?.email) {
      void this.notifications?.sendBookingConfirmationEmail({
        userId,
        to: paidBooking.user.email,
        name: paidBooking.user.name,
        bookingId: paidBooking.id,
        packageName: paidBooking.pkg.name,
        scheduledAt: paidBooking.scheduledAt,
        isSensitive: paidBooking.pkg.isSensitive,
        requiresFasting: paidBooking.pkg.requiresFasting,
        paid: true,
      });
    }

    return paidBooking;
  }

  async calculateCycleDay(_userId: string, dto: CalculateCycleDayDto) {
    const lmp = new Date(dto.lastMenstrualDate);
    const cycleLength = dto.cycleLength || 28;
    const cycleDay = calculateCycleDay(lmp, cycleLength);
    const phase = getCyclePhase(cycleDay, cycleLength);

    const biomarkers = [
      'FSH',
      'LH',
      'TESTOSTERONE',
      'DHEA_S',
      'AMH',
      'ESTRADIOL',
      'PROGESTERONE',
      'TSH',
    ];
    const optimal: string[] = [];
    const suboptimal: string[] = [];

    for (const bio of biomarkers) {
      const rule = DEFAULT_BIOMARKER_GUIDANCE[bio];
      if (isBiomarkerOptimalForDay(rule, cycleDay)) {
        optimal.push(bio);
      } else {
        suboptimal.push(bio);
      }
    }

    return {
      cycleDay,
      phase,
      optimalBiomarkers: optimal,
      suboptimalBiomarkers: suboptimal,
      anyDayBiomarkers: optimal.filter(
        (b) => !['FSH', 'LH', 'ESTRADIOL', 'PROGESTERONE'].includes(b),
      ),
    };
  }

  async getOptimalSlots(
    packageCode: string,
    userId?: string,
    lmpParam?: string,
    cycleLengthParam?: number,
  ) {
    const pkg = await this.prisma.testPackage.findUnique({ where: { code: packageCode } });
    if (!pkg) throw new NotFoundException('Package not found');

    const profile = userId
      ? await this.prisma.userHealthProfile.findUnique({ where: { userId } })
      : null;

    const lmp = lmpParam ? new Date(lmpParam) : profile?.lastMenstrualDate || null;
    const cycleLength = cycleLengthParam || profile?.cycleLength || 28;
    const guidance = parseCycleGuidance(pkg.cycleDayGuidance);

    const timeWindows = [
      { startTime: '07:00', endTime: '08:00', phlebotomistId: 'phleb-1' },
      { startTime: '09:00', endTime: '10:00', phlebotomistId: 'phleb-2' },
      { startTime: '14:00', endTime: '15:00', phlebotomistId: 'phleb-1' },
    ];

    const slots = [];
    for (let dayOffset = 1; dayOffset <= 7; dayOffset++) {
      const slotDate = new Date(Date.now() + dayOffset * 86400000);
      const dateStr = slotDate.toISOString().split('T')[0];
      const cycleDay = lmp ? calculateCycleDay(lmp, cycleLength, slotDate) : null;
      const { suitability, isOptimalWindow } = evaluateBiomarkerSuitability(
        pkg.biomarkers,
        guidance,
        cycleDay,
      );

      for (let idx = 0; idx < timeWindows.length; idx++) {
        const win = timeWindows[idx];
        slots.push({
          id: `${dateStr}_${win.startTime}`,
          date: dateStr,
          startTime: win.startTime,
          endTime: win.endTime,
          phlebotomistId: win.phlebotomistId,
          cycleDay,
          isOptimalWindow,
          biomarkerSuitability: suitability,
        });
      }
    }

    return slots;
  }
}
