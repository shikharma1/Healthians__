import { Injectable, NotFoundException, ForbiddenException, Optional } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateClinicalOrderDto } from './dto/create-clinical-order.dto';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class ClinicalOrdersService {
  constructor(
    private prisma: PrismaService,
    @Optional() private notifications?: NotificationsService,
  ) {}

  async createOrder(providerId: string, dto: CreateClinicalOrderDto) {
    const [patient, pkg] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: dto.patientId } }),
      this.prisma.testPackage.findUnique({ where: { id: dto.packageId } }),
    ]);

    if (!patient) throw new NotFoundException('Patient not found');
    if (!pkg) throw new NotFoundException('Test package not found');

    const order = await this.prisma.clinicalOrder.create({
      data: {
        patientId: dto.patientId,
        providerId,
        packageId: dto.packageId,
        clinicalNotes: dto.clinicalNotes,
        organInventory: dto.organInventory as unknown as Prisma.InputJsonValue,
        bookingId: dto.bookingId,
      },
      include: {
        pkg: true,
        patient: { select: { id: true, name: true, email: true, gender: true } },
        provider: { select: { name: true } },
      },
    });

    if (order.patient?.email) {
      void this.notifications?.sendClinicalOrderEmail({
        userId: dto.patientId,
        to: order.patient.email,
        patientName: order.patient.name,
        providerName: order.provider?.name || 'your clinician',
        packageName: order.pkg.name,
      });
    }

    return order;
  }

  async getOrders(providerId: string) {
    return this.prisma.clinicalOrder.findMany({
      where: { providerId },
      include: { pkg: true, patient: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPatientOrders(patientId: string) {
    return this.prisma.clinicalOrder.findMany({
      where: { patientId },
      include: { pkg: true, provider: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateStatus(id: string, status: OrderStatus, actorId: string, actorRole: string) {
    const order = await this.prisma.clinicalOrder.findUnique({ where: { id } });
    if (!order) throw new NotFoundException('Clinical order not found');
    if (actorRole !== 'ADMIN' && order.providerId !== actorId) {
      throw new ForbiddenException('You can only update your own clinical orders');
    }

    return this.prisma.clinicalOrder.update({
      where: { id },
      data: { status },
      include: { pkg: true, patient: { select: { id: true, name: true, email: true } } },
    });
  }
}
