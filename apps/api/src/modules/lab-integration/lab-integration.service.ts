import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  UnauthorizedException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { LabInterpretationDto } from './dto/lab-interpretation.dto';
import { createHmac, timingSafeEqual } from 'crypto';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class LabIntegrationService {
  constructor(
    private prisma: PrismaService,
    private configService: ConfigService,
    @Optional() private notifications?: NotificationsService,
  ) {}

  async receiveInterpretation(dto: LabInterpretationDto, signature?: string, rawBody?: Buffer) {
    const webhookSecret = this.configService.get<string>('LAB_WEBHOOK_SECRET');
    if (webhookSecret) {
      if (!signature) {
        throw new UnauthorizedException('Missing webhook signature');
      }
      const payloadToHash = rawBody ? rawBody.toString('utf8') : JSON.stringify(dto);
      const expectedHex = createHmac('sha256', webhookSecret).update(payloadToHash).digest('hex');
      const normalizedSig = signature.replace(/^sha256=/, '');

      const sigBuf = Buffer.from(normalizedSig, 'utf8');
      const expectedBuf = Buffer.from(expectedHex, 'utf8');
      if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
        throw new UnauthorizedException('Invalid webhook signature');
      }
    }

    const booking = await this.prisma.booking.findUnique({
      where: { id: dto.bookingId },
      include: {
        pkg: { select: { name: true, isSensitive: true } },
        user: {
          select: {
            email: true,
            name: true,
            healthProfile: { select: { privacyFlags: true } },
          },
        },
      },
    });
    if (!booking) {
      throw new NotFoundException(`Booking ${dto.bookingId} not found`);
    }

    const interpretation = await this.prisma.labInterpretation.upsert({
      where: { bookingId: dto.bookingId },
      update: {
        reportId: dto.reportId,
        payload: dto as unknown as Prisma.InputJsonValue,
        receivedAt: new Date(),
      },
      create: {
        bookingId: dto.bookingId,
        reportId: dto.reportId,
        payload: dto as unknown as Prisma.InputJsonValue,
      },
    });

    await this.prisma.booking.update({
      where: { id: dto.bookingId },
      data: { status: 'COMPLETED' },
    });

    if (booking.user?.email) {
      const flags = (booking.user.healthProfile?.privacyFlags as { privateResults?: boolean } | null) || {};
      void this.notifications?.sendReportReadyEmail({
        userId: booking.userId,
        to: booking.user.email,
        name: booking.user.name,
        bookingId: dto.bookingId,
        packageName: booking.pkg?.name || 'Diagnostic Panel',
        isSensitive: booking.pkg?.isSensitive,
        privateResults: flags.privateResults,
      });
    }

    return interpretation;
  }

  async getUserReports(userId: string) {
    return this.prisma.labInterpretation.findMany({
      where: { booking: { userId } },
      include: {
        booking: {
          include: {
            pkg: { select: { code: true, name: true, category: true, isSensitive: true } },
          },
        },
      },
      orderBy: { receivedAt: 'desc' },
    });
  }

  async getInterpretation(bookingId: string, userId: string, userRole: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        pkg: true,
        labInterpretation: true,
        clinicalOrder: true,
      },
    });

    if (!booking) {
      throw new NotFoundException('Booking not found');
    }

    const isOwner = booking.userId === userId || booking.targetUserId === userId;
    const isAdmin = userRole === 'ADMIN';
    const isAssignedProvider =
      userRole === 'PROVIDER' && booking.clinicalOrder?.providerId === userId;

    if (!isOwner && !isAdmin && !isAssignedProvider) {
      throw new ForbiddenException('You do not have access to this report');
    }

    if (!booking.labInterpretation) {
      throw new NotFoundException('Lab interpretation is not ready yet for this booking');
    }

    return booking.labInterpretation;
  }

  async getReportSummary(bookingId: string, userId: string, userRole: string) {
    const interpretation = await this.getInterpretation(bookingId, userId, userRole);
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: { pkg: true, user: { select: { id: true, name: true, email: true } } },
    });

    return {
      booking,
      interpretation,
    };
  }

  async generateReportPdf(bookingId: string, userId: string, userRole: string): Promise<Buffer> {
    const { booking, interpretation } = await this.getReportSummary(bookingId, userId, userRole);
    const payload = interpretation.payload as unknown as LabInterpretationDto;

    const lines: string[] = [
      'HEALTHIANS DIAGNOSTIC REPORT',
      `Report ID: ${interpretation.reportId}`,
      `Patient: ${booking?.user?.name || 'Patient'}`,
      `Package: ${booking?.pkg?.name || 'Diagnostic Panel'}`,
      `Generated: ${new Date(interpretation.receivedAt).toISOString().split('T')[0]}`,
      '------------------------------------------------------------',
    ];

    for (const item of payload?.interpretations || []) {
      lines.push(
        `${item.biomarkerCode}: ${item.value} ${item.unit} [${item.flag || 'NORMAL'}] (Ref: ${item.referenceRange.min}-${item.referenceRange.max})`,
      );
      lines.push(`  Note: ${item.interpretation}`);
    }

    return buildSimplePdf(lines);
  }
}

/**
 * Generates a minimal valid single-page PDF document from plain text lines.
 */
function buildSimplePdf(lines: string[]): Buffer {
  const escapePdf = (text: string) =>
    text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)').slice(0, 95);

  const textOps = lines
    .slice(0, 42)
    .map((line, i) => `1 0 0 1 48 ${760 - i * 16} Tm (${escapePdf(line)}) Tj`)
    .join('\n');

  const contentStream = `BT\n/F1 10 Tf\n${textOps}\nET`;
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(contentStream, 'utf8')} >> stream\n${contentStream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj + '\n';
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'utf8');
}
