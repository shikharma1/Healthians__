import { ConfigService } from '@nestjs/config';
import { NotificationsService } from './notifications.service';

describe('NotificationsService', () => {
  const mockConfig = {
    get: jest.fn((key: string) => {
      if (key === 'FRONTEND_URL') return 'http://localhost:3000';
      return undefined;
    }),
  } as unknown as ConfigService;

  let service: NotificationsService;

  beforeEach(() => {
    service = new NotificationsService(mockConfig);
  });

  it('sends welcome email via dev-json transport when SMTP_HOST is unset', async () => {
    const res = await service.sendWelcomeEmail('priya@example.com', 'Priya');
    expect(res.sent).toBe(true);
    expect(res.mode).toBe('dev-json');
    expect(res.messageId).toBeTruthy();
  });

  it('skips placeholder @family.local dependent emails', async () => {
    const res = await service.sendWelcomeEmail('dependent.123@family.local', 'Ananya');
    expect(res.sent).toBe(false);
  });

  it('hides sensitive package names in report ready emails when isSensitive or privateResults is true', async () => {
    const spy = jest.spyOn(service, 'sendEmail');
    await service.sendReportReadyEmail({
      to: 'priya@example.com',
      name: 'Priya',
      bookingId: 'bk_123',
      packageName: 'PCOS Hormonal Panel',
      isSensitive: true,
      privateResults: true,
    });

    expect(spy).toHaveBeenCalledTimes(1);
    const [, subject, html, text] = spy.mock.calls[0];
    expect(subject).toBe('Your Healthians Update is Ready');
    expect(subject).not.toContain('PCOS');
    expect(html).not.toContain('PCOS');
    expect(text).not.toContain('PCOS');
  });
});
