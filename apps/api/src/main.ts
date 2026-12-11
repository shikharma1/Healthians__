import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });

  app.use(helmet());
  app.enableCors({ origin: process.env.FRONTEND_URL || 'http://localhost:3000', credentials: true });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new PrismaExceptionFilter());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    })
  );

  const config = new DocumentBuilder()
    .setTitle('Healthians API')
    .setDescription('Women\'s Health Diagnostic Platform API')
    .setVersion('1.0')
    .addBearerAuth()
    .addTag('auth', 'Authentication and session management')
    .addTag('health-profile', 'User health profiles and onboarding')
    .addTag('packages', 'Test packages catalog')
    .addTag('bookings', 'Booking management with cycle awareness')
    .addTag('addresses', 'Saved collection addresses')
    .addTag('family', 'Family member management')
    .addTag('lab-integration', 'Lab webhook endpoints')
    .addTag('reports', 'Lab interpretation reports')
    .addTag('clinical-orders', 'Provider-mediated clinical orders')
    .addTag('users', 'User and patient lookups')
    .addTag('notifications', 'Email notifications')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document);

  const port = process.env.PORT || 3001;
  await app.listen(port);
  console.log(`🚀 Healthians API running on http://localhost:${port}/api/v1`);
  console.log(`📚 Swagger docs: http://localhost:${port}/api/docs`);
}

bootstrap();