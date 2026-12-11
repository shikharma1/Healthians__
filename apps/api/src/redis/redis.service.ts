import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private connected = false;
  private readonly fallbackStore = new Map<string, MemoryEntry>();
  private readonly fallbackCounters = new Map<string, { count: number; expiresAt: number }>();

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const redisUrl = this.configService.get<string>('REDIS_URL');
    if (!redisUrl || process.env.NODE_ENV === 'test') {
      return;
    }

    try {
      this.client = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: (times) => (times > 2 ? null : 500),
      });

      this.client.on('error', (err) => {
        if (this.connected) {
          this.logger.warn(`Redis connection error (${err.message}); falling back to memory.`);
        }
        this.connected = false;
      });

      this.client.on('ready', () => {
        this.connected = true;
      });

      await this.client.connect();
      await this.client.ping();
      this.connected = true;
      this.logger.log('Connected to Redis');
    } catch (err) {
      this.connected = false;
      this.logger.warn(
        `Redis unavailable at startup (${(err as Error).message}); using in-memory fallback.`,
      );
      if (this.client) {
        this.client.disconnect();
        this.client = null;
      }
    }
  }

  async onModuleDestroy() {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
      this.client = null;
      this.connected = false;
    }
  }

  isConnected(): boolean {
    return this.connected && this.client !== null;
  }

  async ping(): Promise<'connected' | 'disconnected' | 'disabled'> {
    if (!this.client) {
      return this.configService.get<string>('REDIS_URL') ? 'disconnected' : 'disabled';
    }
    try {
      const res = await this.client.ping();
      this.connected = res === 'PONG';
      return this.connected ? 'connected' : 'disconnected';
    } catch {
      this.connected = false;
      return 'disconnected';
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    if (this.isConnected() && this.client) {
      try {
        const raw = await this.client.get(key);
        return raw ? (JSON.parse(raw) as T) : null;
      } catch {
        // Fall through to memory store
      }
    }

    const entry = this.fallbackStore.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.fallbackStore.delete(key);
      return null;
    }
    return JSON.parse(entry.value) as T;
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    const serialized = JSON.stringify(value);
    if (this.isConnected() && this.client) {
      try {
        await this.client.set(key, serialized, 'EX', ttlSeconds);
        return;
      } catch {
        // Fall through to memory store
      }
    }

    this.fallbackStore.set(key, {
      value: serialized,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async del(key: string): Promise<void> {
    if (this.isConnected() && this.client) {
      try {
        await this.client.del(key);
      } catch {
        // Ignore and also clear memory store
      }
    }
    this.fallbackStore.delete(key);
  }

  async incrementWithTtl(key: string, windowSeconds: number): Promise<number> {
    if (this.isConnected() && this.client) {
      try {
        const count = await this.client.incr(key);
        if (count === 1) {
          await this.client.expire(key, windowSeconds);
        }
        return count;
      } catch {
        // Fall through to memory counter
      }
    }

    const now = Date.now();
    const existing = this.fallbackCounters.get(key);
    if (!existing || existing.expiresAt <= now) {
      this.fallbackCounters.set(key, { count: 1, expiresAt: now + windowSeconds * 1000 });
      if (this.fallbackCounters.size > 1000) {
        for (const [k, v] of this.fallbackCounters.entries()) {
          if (v.expiresAt <= now) this.fallbackCounters.delete(k);
        }
      }
      return 1;
    }
    existing.count += 1;
    return existing.count;
  }

  async revokeJti(jti: string, ttlSeconds = 900): Promise<void> {
    await this.setJson(`revoked:jti:${jti}`, { revoked: true }, ttlSeconds);
  }

  async isJtiRevoked(jti: string): Promise<boolean> {
    const entry = await this.getJson<{ revoked: boolean }>(`revoked:jti:${jti}`);
    return Boolean(entry?.revoked);
  }
}
