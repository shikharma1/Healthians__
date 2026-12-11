import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHmac } from 'crypto';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const request = require('supertest');
import { AppModule } from './app.module';
import { PrismaService } from './prisma/prisma.service';

describe('Healthians API HTTP Integration Tests', () => {
  let app: INestApplication;

  const users: any[] = [];
  const refreshTokens: any[] = [];
  const profiles: any[] = [];
  const packages: any[] = [
    {
      id: 'pkg_pcos',
      code: 'PCOS_PANEL',
      name: 'PCOS Hormonal Panel',
      description: 'Hormonal panel',
      category: 'WOMENS_HEALTH',
      targetLifeStages: ['REPRODUCTIVE'],
      targetGenders: ['FEMALE'],
      basePrice: 249900,
      discountedPrice: 219900,
      biomarkers: ['FSH', 'LH', 'AMH'],
      cycleDayGuidance: { FSH: 'Day 2-3', LH: 'Day 2-3', AMH: 'Any day' },
      pregnancyTrimester: null,
      isSensitive: true,
      discreetPackaging: true,
      requiresFasting: true,
      preparationNotes: 'Fast 10 hours',
      isActive: true,
      sortOrder: 1,
    },
  ];
  const addresses: any[] = [];
  const familyMembers: any[] = [];
  const bookings: any[] = [];
  const clinicalOrders: any[] = [];
  const interpretations: any[] = [];
  const notifications: any[] = [];

  let seq = 1;
  const nextId = (prefix: string) => `${prefix}_${seq++}`;

  const fakePrisma: any = {
    onModuleInit: jest.fn(),
    onModuleDestroy: jest.fn(),
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb(fakePrisma)),
    user: {
      findUnique: jest.fn(async ({ where, include }: any) => {
        const u = users.find((x) => (where.id ? x.id === where.id : x.email === where.email)) || null;
        if (!u) return null;
        if (include?.healthProfile) {
          return { ...u, healthProfile: profiles.find((p) => p.userId === u.id) || null };
        }
        return u;
      }),
      findMany: jest.fn(async () => users),
      create: jest.fn(async ({ data }: any) => {
        const created = { id: nextId('usr'), createdAt: new Date(), updatedAt: new Date(), ...data };
        users.push(created);
        return created;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = users.findIndex((u) => u.id === where.id);
        if (idx === -1) return null;
        users[idx] = { ...users[idx], ...data };
        return users[idx];
      }),
    },
    refreshToken: {
      create: jest.fn(async ({ data }: any) => {
        const rt = { id: nextId('rt'), ...data };
        refreshTokens.push(rt);
        return rt;
      }),
      findUnique: jest.fn(async ({ where }: any) => refreshTokens.find((r) => r.token === where.token) || null),
      delete: jest.fn(async ({ where }: any) => {
        const idx = refreshTokens.findIndex((r) => r.id === where.id);
        if (idx !== -1) refreshTokens.splice(idx, 1);
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        for (let i = refreshTokens.length - 1; i >= 0; i--) {
          if (refreshTokens[i].token === where.token) refreshTokens.splice(i, 1);
        }
      }),
    },
    userHealthProfile: {
      findUnique: jest.fn(async ({ where }: any) => profiles.find((p) => p.userId === where.userId) || null),
      create: jest.fn(async ({ data }: any) => {
        const p = { id: nextId('prof'), conditions: [], pregnancyStatus: 'NOT_PREGNANT', privacyFlags: {}, ...data };
        profiles.push(p);
        return p;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = profiles.findIndex((p) => p.userId === where.userId);
        profiles[idx] = { ...profiles[idx], ...data };
        return profiles[idx];
      }),
    },
    testPackage: {
      findUnique: jest.fn(async ({ where }: any) =>
        packages.find((p) => (where.code ? p.code === where.code : p.id === where.id)) || null,
      ),
      findMany: jest.fn(async () => packages),
    },
    address: {
      findMany: jest.fn(async ({ where }: any) => addresses.filter((a) => a.userId === where.userId)),
      findFirst: jest.fn(async ({ where }: any) => addresses.find((a) => a.id === where.id && a.userId === where.userId) || null),
      create: jest.fn(async ({ data }: any) => {
        const a = { id: nextId('addr'), ...data };
        addresses.push(a);
        return a;
      }),
      updateMany: jest.fn(async () => ({ count: 0 })),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = addresses.findIndex((a) => a.id === where.id);
        addresses[idx] = { ...addresses[idx], ...data };
        return addresses[idx];
      }),
      delete: jest.fn(async ({ where }: any) => {
        const idx = addresses.findIndex((a) => a.id === where.id);
        if (idx !== -1) addresses.splice(idx, 1);
      }),
    },
    familyMember: {
      findUnique: jest.fn(async ({ where }: any) =>
        familyMembers.find(
          (f) => f.ownerId === where.ownerId_memberId.ownerId && f.memberId === where.ownerId_memberId.memberId,
        ) || null,
      ),
      findMany: jest.fn(async ({ where }: any) => familyMembers.filter((f) => f.ownerId === where.ownerId)),
      create: jest.fn(async ({ data }: any) => {
        const f = { id: nextId('fam'), ...data };
        familyMembers.push(f);
        return f;
      }),
    },
    booking: {
      create: jest.fn(async ({ data }: any) => {
        const b = { id: nextId('bk'), status: 'PENDING', paymentStatus: 'PENDING', createdAt: new Date(), ...data };
        bookings.push(b);
        return { ...b, pkg: packages.find((p) => p.id === b.packageId), address: null };
      }),
      findFirst: jest.fn(async ({ where }: any) => {
        const b = bookings.find((x) => x.id === where.id && x.userId === where.userId) || null;
        if (!b) return null;
        return {
          ...b,
          pkg: packages.find((p) => p.id === b.packageId),
          labInterpretation: interpretations.find((i) => i.bookingId === b.id) || null,
        };
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        const b = bookings.find((x) => x.id === where.id) || null;
        if (!b) return null;
        return {
          ...b,
          pkg: packages.find((p) => p.id === b.packageId),
          user: users.find((u) => u.id === b.userId),
          labInterpretation: interpretations.find((i) => i.bookingId === b.id) || null,
          clinicalOrder: clinicalOrders.find((c) => c.bookingId === b.id) || null,
        };
      }),
      findMany: jest.fn(async ({ where }: any) =>
        bookings
          .filter((b) => b.userId === where.userId)
          .map((b) => ({ ...b, pkg: packages.find((p) => p.id === b.packageId) })),
      ),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = bookings.findIndex((b) => b.id === where.id);
        bookings[idx] = { ...bookings[idx], ...data };
        return { ...bookings[idx], pkg: packages.find((p) => p.id === bookings[idx].packageId) };
      }),
    },
    clinicalOrder: {
      create: jest.fn(async ({ data }: any) => {
        const co = { id: nextId('co'), status: 'PENDING', createdAt: new Date(), ...data };
        clinicalOrders.push(co);
        return {
          ...co,
          pkg: packages.find((p) => p.id === co.packageId),
          patient: users.find((u) => u.id === co.patientId),
        };
      }),
      findMany: jest.fn(async () => clinicalOrders),
    },
    labInterpretation: {
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const idx = interpretations.findIndex((i) => i.bookingId === where.bookingId);
        if (idx !== -1) {
          interpretations[idx] = { ...interpretations[idx], ...update };
          return interpretations[idx];
        }
        const created = { id: nextId('int'), receivedAt: new Date(), ...create };
        interpretations.push(created);
        return created;
      }),
      findMany: jest.fn(async () => interpretations),
    },
    notification: {
      create: jest.fn(async ({ data }: any) => {
        const n = { id: nextId('notif'), readAt: null, createdAt: new Date(), ...data };
        notifications.push(n);
        return n;
      }),
      findMany: jest.fn(async ({ where }: any) => notifications.filter((n) => n.userId === where.userId)),
      count: jest.fn(async ({ where }: any) =>
        notifications.filter((n) => n.userId === where.userId && (where.readAt === null ? n.readAt === null : true)).length,
      ),
      findFirst: jest.fn(async ({ where }: any) =>
        notifications.find((n) => n.id === where.id && n.userId === where.userId) || null,
      ),
      update: jest.fn(async ({ where, data }: any) => {
        const idx = notifications.findIndex((n) => n.id === where.id);
        notifications[idx] = { ...notifications[idx], ...data };
        return notifications[idx];
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        let count = 0;
        notifications.forEach((n, idx) => {
          if (n.userId === where.userId && n.readAt === null) {
            notifications[idx] = { ...n, ...data };
            count++;
          }
        });
        return { count };
      }),
    },
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = 'integration-test-secret-key';
    process.env.LAB_API_KEY = 'test-lab-key';
    process.env.LAB_WEBHOOK_SECRET = 'test-webhook-secret';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(fakePrisma)
      .compile();

    app = moduleRef.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('exercises end-to-end auth, health profile PIN, bookings, clinical orders, lab webhook & PDF reports', async () => {
    const server = app.getHttpServer();

    // 1. Health check
    await request(server)
      .get('/api/v1/health')
      .expect(200)
      .expect((res: { body: { status: string; database: string } }) => {
        expect(res.body.status).toBe('ok');
        expect(res.body.database).toBe('connected');
      });

    // 2. Register patient + duplicate email rejection
    const regRes = await request(server)
      .post('/api/v1/auth/register')
      .send({
        name: 'Priya Tester',
        email: 'priya@test.com',
        password: 'Password123!',
        gender: 'FEMALE',
        dateOfBirth: '1995-03-15',
      })
      .expect(201);

    expect(regRes.body.user.passwordHash).toBeUndefined();
    const patientToken = regRes.body.accessToken;
    const patientRefresh = regRes.body.refreshToken;
    const patientId = regRes.body.user.id;

    await request(server)
      .post('/api/v1/auth/register')
      .send({ name: 'Dup', email: 'priya@test.com', password: 'Password123!' })
      .expect(409);

    // 3. Refresh token security checks & rotation
    await request(server).post('/api/v1/auth/refresh').send({ refreshToken: patientToken }).expect(401);
    const rotatedRes = await request(server)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: patientRefresh })
      .expect(200);
    expect(rotatedRes.body.accessToken).toBeTruthy();
    // Replay of old refresh token must fail
    await request(server).post('/api/v1/auth/refresh').send({ refreshToken: patientRefresh }).expect(401);

    // 4. Wizard & Health Profile + PIN protection
    await request(server)
      .post('/api/v1/health-profile/wizard')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        step: 4,
        step1: { age: 30, menstrualStatus: 'REGULAR', lastMenstrualDate: '2026-05-01', cycleLength: 28 },
        step2: { lifeStage: 'REPRODUCTIVE', goal: 'WELLNESS' },
        step3: { conditions: ['PCOS'] },
      })
      .expect(201);

    // ValidationPipe rejects non-whitelisted fields
    await request(server)
      .post('/api/v1/health-profile')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ unknownField: 'hack' })
      .expect(400);

    // Save PIN & verify pinHash is never returned
    const profRes = await request(server)
      .post('/api/v1/health-profile')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ privacyFlags: { privateResults: true, pin: '4321' } })
      .expect(201);
    expect(profRes.body.privacyFlags.pinHash).toBeUndefined();
    expect(profRes.body.privacyFlags.hasPin).toBe(true);

    await request(server)
      .post('/api/v1/health-profile/verify-pin')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ pin: '4321' })
      .expect(200)
      .expect(({ body }: { body: { valid: boolean } }) => expect(body.valid).toBe(true));

    await request(server)
      .post('/api/v1/health-profile/verify-pin')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ pin: '0000' })
      .expect(200)
      .expect(({ body }: { body: { valid: boolean } }) => expect(body.valid).toBe(false));

    // 5. Clinical order role guard & OrganInventoryDto validation
    await request(server)
      .post('/api/v1/clinical-orders')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        patientId,
        packageId: 'pkg_pcos',
        clinicalNotes: 'Should fail for patient',
        organInventory: { ovaries: true, uterus: true, prostate: false },
      })
      .expect(403);

    // Promote a second user to PROVIDER directly in fake store and login
    const provReg = await request(server)
      .post('/api/v1/auth/register')
      .send({ name: 'Dr Rao', email: 'dr@test.com', password: 'Password123!' })
      .expect(201);
    users.find((u) => u.id === provReg.body.user.id).role = 'PROVIDER';
    const provLogin = await request(server)
      .post('/api/v1/auth/login')
      .send({ email: 'dr@test.com', password: 'Password123!' })
      .expect(200);
    const providerToken = provLogin.body.accessToken;

    await request(server)
      .post('/api/v1/clinical-orders')
      .set('Authorization', `Bearer ${providerToken}`)
      .send({
        patientId,
        packageId: 'pkg_pcos',
        clinicalNotes: 'Evaluate LH/FSH ratio',
        organInventory: { ovaries: true, uterus: true, prostate: false, breasts: true },
      })
      .expect(201);

    // 6. Booking creation, cycle day, reschedule & payment
    const bookingRes = await request(server)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        packageCode: 'PCOS_PANEL',
        preferredDate: '2026-05-03',
        preferredTimeSlot: '09:00-10:00',
      })
      .expect(201);
    const bookingId = bookingRes.body.id;
    expect(bookingRes.body.cycleDayAtBooking).toBe(3);
    expect(bookingRes.body.optimalWindow).toBe(true);

    await request(server)
      .patch(`/api/v1/bookings/${bookingId}/reschedule`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ newDate: '2026-05-02', newTimeSlot: '07:00-08:00' })
      .expect(200);

    await request(server)
      .post(`/api/v1/bookings/${bookingId}/pay`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ paymentMethod: 'ONLINE' })
      .expect(200)
      .expect(({ body }: { body: { paymentStatus: string; status: string } }) => {
        expect(body.paymentStatus).toBe('PAID');
        expect(body.status).toBe('CONFIRMED');
      });

    // 7. Lab webhook HMAC + Report ownership + PDF export
    const labPayload = {
      bookingId,
      reportId: 'REP-100',
      generatedAt: '2026-05-04T10:00:00Z',
      interpretations: [
        {
          biomarkerCode: 'FSH',
          value: 6.5,
          unit: 'mIU/mL',
          referenceRange: { min: 3.5, max: 12.5, context: 'Follicular' },
          flag: 'NORMAL',
          interpretation: 'Within normal follicular phase range.',
          severity: 'INFO',
          actionItems: ['Share with your clinician'],
        },
      ],
    };
    const rawJson = JSON.stringify(labPayload);
    const validSig = createHmac('sha256', 'test-webhook-secret').update(rawJson).digest('hex');

    await request(server)
      .post('/api/v1/lab/interpretation')
      .set('x-lab-api-key', 'test-lab-key')
      .set('x-lab-signature', 'bad_sig')
      .set('Content-Type', 'application/json')
      .send(rawJson)
      .expect(401);

    await request(server)
      .post('/api/v1/lab/interpretation')
      .set('x-lab-api-key', 'test-lab-key')
      .set('x-lab-signature', validSig)
      .set('Content-Type', 'application/json')
      .send(rawJson)
      .expect(201);

    // Unauthenticated & wrong user must be blocked from reports
    await request(server).get(`/api/v1/reports/${bookingId}/interpretation`).expect(401);
    await request(server)
      .get(`/api/v1/reports/${bookingId}/interpretation`)
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(403);

    // Owner gets JSON interpretation and valid PDF
    await request(server)
      .get(`/api/v1/reports/${bookingId}/interpretation`)
      .set('Authorization', `Bearer ${patientToken}`)
      .expect(200)
      .expect(({ body }: { body: { reportId: string } }) => expect(body.reportId).toBe('REP-100'));

    // 8. Addresses, Family, Users & Packages routes
    const addrRes = await request(server)
      .post('/api/v1/addresses')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ label: 'Home', line1: '10 MG Road', city: 'Bengaluru', state: 'KA', postalCode: '560001', isDefault: true })
      .expect(201);
    expect(addrRes.body.label).toBe('Home');

    await request(server)
      .get('/api/v1/addresses')
      .set('Authorization', `Bearer ${patientToken}`)
      .expect(200);

    await request(server)
      .post('/api/v1/family')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ name: 'Ananya', relationship: 'Sister', gender: 'FEMALE' })
      .expect(201);

    await request(server)
      .get('/api/v1/users/patients')
      .set('Authorization', `Bearer ${providerToken}`)
      .expect(200);

    await request(server).get('/api/v1/packages').expect(200);
    await request(server).get('/api/v1/packages/womens-health').expect(200);
    await request(server)
      .post('/api/v1/notifications/test')
      .set('Authorization', `Bearer ${patientToken}`)
      .expect(200)
      .expect(({ body }: { body: { sent: boolean } }) => expect(body.sent).toBe(true));

    await request(server)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${patientToken}`)
      .expect(200)
      .expect(({ body }: { body: { items: any[]; unreadCount: number } }) => {
        expect(body.items.length).toBeGreaterThan(0);
        expect(body.unreadCount).toBeGreaterThan(0);
      });

    await request(server)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${patientToken}`)
      .expect(200);

    const pdfRes = await request(server)
      .get(`/api/v1/reports/${bookingId}/download`)
      .set('Authorization', `Bearer ${patientToken}`)
      .expect(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.isBuffer(pdfRes.body) ? pdfRes.body.toString('utf8') : String(pdfRes.text)).toContain('%PDF-1.4');

    // Instant access-token revocation on logout
    await request(server)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ refreshToken: rotatedRes.body.refreshToken })
      .expect(200);

    await request(server)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${patientToken}`)
      .expect(401);
  });
});
