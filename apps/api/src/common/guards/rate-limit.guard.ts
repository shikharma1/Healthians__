import {
  Injectable,
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import { RedisService } from '../../redis/redis.service';

interface RateEntry {
  count: number;
  resetAt: number;
}

/**
 * Redis-backed sliding window rate limiter with automatic in-memory fallback.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly store = new Map<string, RateEntry>();
  private readonly windowSeconds = 60;
  private readonly maxRequests = 20;

  constructor(@Optional() private readonly redis?: RedisService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const ip = req.ip || req.headers['x-forwarded-for'] || 'unknown';
    const key = `ratelimit:${ip}:${req.path || ''}`;

    if (this.redis) {
      const count = await this.redis.incrementWithTtl(key, this.windowSeconds);
      if (count > this.maxRequests) {
        throw new HttpException(
          'Too many requests, please try again later',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      return true;
    }

    const now = Date.now();
    const current = this.store.get(key);
    if (!current || current.resetAt <= now) {
      this.store.set(key, { count: 1, resetAt: now + this.windowSeconds * 1000 });
      if (this.store.size > 1000) {
        this.cleanup(now);
      }
      return true;
    }

    if (current.count >= this.maxRequests) {
      throw new HttpException(
        'Too many requests, please try again later',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    current.count += 1;
    return true;
  }

  private cleanup(now: number) {
    for (const [key, entry] of this.store.entries()) {
      if (entry.resetAt <= now) {
        this.store.delete(key);
      }
    }
  }
}
