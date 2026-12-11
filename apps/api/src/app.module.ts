import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';
import { HealthProfileModule } from './modules/health-profile/health-profile.module';
import { PackagesModule } from './modules/packages/packages.module';
import { BookingModule } from './modules/booking/booking.module';
import { LabIntegrationModule } from './modules/lab-integration/lab-integration.module';
import { ClinicalOrdersModule } from './modules/clinical-orders/clinical-orders.module';
import { AuthModule } from './modules/auth/auth.module';
import { AddressesModule } from './modules/addresses/addresses.module';
import { FamilyModule } from './modules/family/family.module';
import { UsersModule } from './modules/users/users.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    PrismaModule,
    RedisModule,
    NotificationsModule,
    AuthModule,
    HealthProfileModule,
    PackagesModule,
    BookingModule,
    LabIntegrationModule,
    ClinicalOrdersModule,
    AddressesModule,
    FamilyModule,
    UsersModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
