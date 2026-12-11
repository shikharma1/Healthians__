import { ConfigService } from '@nestjs/config';
import { RedisService } from './redis.service';

describe('RedisService (fallback mode)', () => {
  const mockConfig = {
    get: jest.fn(() => undefined),
  } as unknown as ConfigService;

  let service: RedisService;

  beforeEach(() => {
    service = new RedisService(mockConfig);
  });

  it('stores and retrieves cached JSON values', async () => {
    await service.setJson('packages:all', [{ code: 'PCOS_PANEL' }], 60);
    const cached = await service.getJson<Array<{ code: string }>>('packages:all');
    expect(cached).toEqual([{ code: 'PCOS_PANEL' }]);

    await service.del('packages:all');
    expect(await service.getJson('packages:all')).toBeNull();
  });

  it('tracks rate-limit counters and JTI revocation', async () => {
    expect(await service.incrementWithTtl('rl:ip1', 60)).toBe(1);
    expect(await service.incrementWithTtl('rl:ip1', 60)).toBe(2);

    expect(await service.isJtiRevoked('jti-123')).toBe(false);
    await service.revokeJti('jti-123', 60);
    expect(await service.isJtiRevoked('jti-123')).toBe(true);
  });
});
