import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../../prisma/prisma.service';

export interface EmailSendResult {
  sent: boolean;
  mode: 'smtp' | 'dev-json';
  messageId?: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly transporter: nodemailer.Transporter;
  private readonly mode: 'smtp' | 'dev-json';
  private readonly fromAddress: string;
  private readonly frontendUrl: string;

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly prisma?: PrismaService,
  ) {
    const host = this.configService.get<string>('SMTP_HOST');
    const port = Number(this.configService.get<string>('SMTP_PORT') || 587);
    const secure = this.configService.get<string>('SMTP_SECURE') === 'true';
    const user = this.configService.get<string>('SMTP_USER');
    const pass = this.configService.get<string>('SMTP_PASS');

    this.fromAddress =
      this.configService.get<string>('SMTP_FROM') || 'Healthians Care <no-reply@healthians.local>';
    this.frontendUrl = this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000';

    if (host) {
      this.mode = 'smtp';
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: user && pass ? { user, pass } : undefined,
      });
    } else {
      this.mode = 'dev-json';
      this.transporter = nodemailer.createTransport({ jsonTransport: true });
      this.logger.log(
        'SMTP_HOST not set; using dev-json transport for emails (configure SMTP_* in .env for real delivery).',
      );
    }
  }

  async createInApp(userId: string | undefined, title: string, message: string, link?: string) {
    if (!userId || !this.prisma?.notification) return null;
    try {
      return await this.prisma.notification.create({
        data: { userId, title, message, link },
      });
    } catch (err) {
      this.logger.warn(`Failed to store in-app notification: ${(err as Error).message}`);
      return null;
    }
  }

  async listForUser(userId: string) {
    if (!this.prisma?.notification) return { items: [], unreadCount: 0 };
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 20,
      }),
      this.prisma.notification.count({
        where: { userId, readAt: null },
      }),
    ]);
    return { items, unreadCount };
  }

  async markRead(id: string, userId: string) {
    if (!this.prisma?.notification) return { success: true };
    const existing = await this.prisma.notification.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundException('Notification not found');
    return this.prisma.notification.update({
      where: { id },
      data: { readAt: existing.readAt ?? new Date() },
    });
  }

  async markAllRead(userId: string) {
    if (!this.prisma?.notification) return { count: 0 };
    return this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  async sendEmail(to: string, subject: string, html: string, text: string): Promise<EmailSendResult> {
    if (!to || to.endsWith('@family.local')) {
      return { sent: false, mode: this.mode };
    }

    try {
      const info = await this.transporter.sendMail({
        from: this.fromAddress,
        to,
        subject,
        text,
        html,
      });

      if (this.mode === 'dev-json') {
        this.logger.log(`[DEV EMAIL] To=${to} | Subject="${subject}" | MessageId=${info.messageId}`);
      } else {
        this.logger.log(`Email sent to ${to}: ${info.messageId}`);
      }

      return { sent: true, mode: this.mode, messageId: info.messageId };
    } catch (err) {
      this.logger.error(`Failed to send email to ${to}: ${(err as Error).message}`);
      return { sent: false, mode: this.mode };
    }
  }

  async sendWelcomeEmail(to: string, name: string, userId?: string) {
    const subject = 'Welcome to Healthians Women’s Health';
    const text = `Hi ${name},\n\nWelcome to Healthians! Complete your life-stage profile to get cycle-aware test recommendations: ${this.frontendUrl}/onboarding/womens-health`;
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#171717">
        <h2>Welcome to Healthians, ${escapeHtml(name)}!</h2>
        <p>Your account is ready. Complete your 2-minute life-stage profile to unlock cycle-aware scheduling and personalized diagnostic packages.</p>
        <p><a href="${this.frontendUrl}/onboarding/womens-health" style="display:inline-block;padding:10px 18px;background:#0068c0;color:#fff;text-decoration:none;border-radius:6px">Complete Health Profile</a></p>
      </div>
    `;
    await this.createInApp(
      userId,
      'Welcome to Healthians',
      'Complete your life-stage profile to unlock cycle-aware test recommendations.',
      '/onboarding/womens-health',
    );
    return this.sendEmail(to, subject, html, text);
  }

  async sendBookingConfirmationEmail(params: {
    userId?: string;
    to: string;
    name: string;
    bookingId: string;
    packageName: string;
    scheduledAt?: Date | null;
    isSensitive?: boolean;
    requiresFasting?: boolean;
    paid?: boolean;
  }) {
    const discreet = Boolean(params.isSensitive);
    const displayPackage = discreet ? 'your diagnostic test panel' : params.packageName;
    const dateLabel = params.scheduledAt
      ? params.scheduledAt.toISOString().split('T')[0]
      : 'To be scheduled';
    const subject = params.paid ? 'Healthians Booking Confirmed' : 'Healthians Booking Created';

    const fastingNote = params.requiresFasting
      ? 'Reminder: 10–12 hours of fasting is recommended before sample collection.'
      : '';
    const text = `Hi ${params.name},\n\nYour booking (${params.bookingId}) for ${displayPackage} has been ${params.paid ? 'confirmed' : 'created'} for ${dateLabel}.\n${fastingNote}\nView details: ${this.frontendUrl}/dashboard/bookings`;
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#171717">
        <h2>${subject}</h2>
        <p>Hi ${escapeHtml(params.name)},</p>
        <p>Your booking for <strong>${escapeHtml(displayPackage)}</strong> (${escapeHtml(params.bookingId)}) is ${params.paid ? 'confirmed' : 'saved'} for <strong>${escapeHtml(dateLabel)}</strong>.</p>
        ${fastingNote ? `<p>${escapeHtml(fastingNote)}</p>` : ''}
        <p><a href="${this.frontendUrl}/dashboard/bookings">Manage Booking</a></p>
      </div>
    `;
    await this.createInApp(
      params.userId,
      params.paid ? 'Booking Confirmed' : 'Booking Created',
      `Your booking for ${displayPackage} is scheduled (${dateLabel}).`,
      '/dashboard/bookings',
    );
    return this.sendEmail(params.to, subject, html, text);
  }

  async sendBookingRescheduledEmail(params: {
    userId?: string;
    to: string;
    name: string;
    bookingId: string;
    newDate: string;
    newTimeSlot: string;
  }) {
    const subject = 'Healthians Collection Rescheduled';
    const text = `Hi ${params.name},\n\nYour booking (${params.bookingId}) has been rescheduled to ${params.newDate} (${params.newTimeSlot}).\nView bookings: ${this.frontendUrl}/dashboard/bookings`;
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#171717">
        <h2>Collection Rescheduled</h2>
        <p>Hi ${escapeHtml(params.name)}, your booking (${escapeHtml(params.bookingId)}) is now scheduled for <strong>${escapeHtml(params.newDate)}</strong> (${escapeHtml(params.newTimeSlot)}).</p>
        <p><a href="${this.frontendUrl}/dashboard/bookings">View Bookings</a></p>
      </div>
    `;
    await this.createInApp(
      params.userId,
      'Booking Rescheduled',
      `Your sample collection moved to ${params.newDate} (${params.newTimeSlot}).`,
      '/dashboard/bookings',
    );
    return this.sendEmail(params.to, subject, html, text);
  }

  async sendBookingCancelledEmail(params: {
    userId?: string;
    to: string;
    name: string;
    bookingId: string;
  }) {
    const subject = 'Healthians Booking Cancelled';
    const text = `Hi ${params.name},\n\nYour booking (${params.bookingId}) has been cancelled. You can rebook anytime at ${this.frontendUrl}/packages.`;
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#171717">
        <h2>Booking Cancelled</h2>
        <p>Hi ${escapeHtml(params.name)}, your booking (${escapeHtml(params.bookingId)}) has been cancelled.</p>
        <p><a href="${this.frontendUrl}/packages">Browse Packages</a></p>
      </div>
    `;
    await this.createInApp(
      params.userId,
      'Booking Cancelled',
      `Booking ${params.bookingId} has been cancelled.`,
      '/dashboard/bookings',
    );
    return this.sendEmail(params.to, subject, html, text);
  }

  async sendReportReadyEmail(params: {
    userId?: string;
    to: string;
    name: string;
    bookingId: string;
    packageName: string;
    isSensitive?: boolean;
    privateResults?: boolean;
  }) {
    const discreet = Boolean(params.isSensitive || params.privateResults);
    const subject = discreet
      ? 'Your Healthians Update is Ready'
      : `Your ${params.packageName} Report is Ready`;
    const bodyDesc = discreet
      ? 'A new diagnostic update is ready in your private dashboard. Sign in securely (and enter your privacy PIN if enabled) to view it.'
      : `Your diagnostic report for ${params.packageName} is ready with biomarker interpretations.`;

    const text = `Hi ${params.name},\n\n${bodyDesc}\nView securely: ${this.frontendUrl}/dashboard/reports?bookingId=${params.bookingId}`;
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#171717">
        <h2>${escapeHtml(subject)}</h2>
        <p>Hi ${escapeHtml(params.name)},</p>
        <p>${escapeHtml(bodyDesc)}</p>
        <p><a href="${this.frontendUrl}/dashboard/reports?bookingId=${encodeURIComponent(params.bookingId)}" style="display:inline-block;padding:10px 18px;background:#0068c0;color:#fff;text-decoration:none;border-radius:6px">View Report Securely</a></p>
      </div>
    `;
    await this.createInApp(
      params.userId,
      discreet ? 'New Diagnostic Update' : `${params.packageName} Report Ready`,
      bodyDesc,
      `/dashboard/reports?bookingId=${params.bookingId}`,
    );
    return this.sendEmail(params.to, subject, html, text);
  }

  async sendClinicalOrderEmail(params: {
    userId?: string;
    to: string;
    patientName: string;
    providerName: string;
    packageName: string;
  }) {
    const subject = 'New Doctor-Recommended Diagnostic Panel';
    const text = `Hi ${params.patientName},\n\nDr. ${params.providerName} has recommended "${params.packageName}" for you. Schedule your sample collection from your dashboard: ${this.frontendUrl}/dashboard`;
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#171717">
        <h2>New Clinical Recommendation</h2>
        <p>Hi ${escapeHtml(params.patientName)},</p>
        <p>Dr. ${escapeHtml(params.providerName)} has recommended <strong>${escapeHtml(params.packageName)}</strong> for you.</p>
        <p><a href="${this.frontendUrl}/dashboard">View &amp; Schedule in Dashboard</a></p>
      </div>
    `;
    await this.createInApp(
      params.userId,
      'Doctor-Recommended Panel',
      `Dr. ${params.providerName} recommended ${params.packageName}.`,
      '/dashboard',
    );
    return this.sendEmail(params.to, subject, html, text);
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
