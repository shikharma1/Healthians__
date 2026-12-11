import { Injectable, UnauthorizedException, ConflictException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import * as bcrypt from 'bcrypt';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { NotificationsService } from '../notifications/notifications.service';
import { RedisService } from '../../redis/redis.service';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private configService: ConfigService,
    @Optional() private notifications?: NotificationsService,
    @Optional() private redis?: RedisService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException('Email already registered');

    const passwordHash = await bcrypt.hash(dto.password, 12);
    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        name: dto.name.trim(),
        role: 'USER',
        gender: dto.gender,
        dateOfBirth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
      },
    });

    const tokens = await this.generateTokens(user.id, user.email, user.role);
    void this.notifications?.sendWelcomeEmail(user.email, user.name, user.id);
    return { user: this.sanitizeUser(user), ...tokens };
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new UnauthorizedException('Invalid credentials');

    const valid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!valid) throw new UnauthorizedException('Invalid credentials');

    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    const tokens = await this.generateTokens(updated.id, updated.email, updated.role);
    return { user: this.sanitizeUser(updated), ...tokens };
  }

  async refreshToken(token: string) {
    if (!token) {
      throw new UnauthorizedException('Refresh token is required');
    }

    const secret =
      this.configService.get<string>('JWT_SECRET') || 'dev-secret-change-in-production';

    let payload: { sub: string; email: string; role: string; type?: string };
    try {
      payload = await this.jwtService.verifyAsync(token, { secret });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (payload.type !== 'refresh') {
      throw new UnauthorizedException('Invalid token type');
    }

    const storedToken = await this.prisma.refreshToken.findUnique({ where: { token } });
    if (!storedToken || storedToken.expiresAt <= new Date()) {
      if (storedToken) {
        await this.prisma.refreshToken.delete({ where: { id: storedToken.id } });
      }
      throw new UnauthorizedException('Refresh token expired or revoked');
    }

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    // Rotate refresh token so each refresh token is single-use
    await this.prisma.refreshToken.delete({ where: { id: storedToken.id } });
    return this.generateTokens(user.id, user.email, user.role);
  }

  async logout(refreshToken?: string, accessToken?: string) {
    if (refreshToken) {
      await this.prisma.refreshToken.deleteMany({ where: { token: refreshToken } });
    }
    if (accessToken && this.redis) {
      try {
        const decoded = this.jwtService.decode(accessToken) as { jti?: string; exp?: number } | null;
        if (decoded?.jti) {
          const remaining = decoded.exp
            ? Math.max(60, decoded.exp - Math.floor(Date.now() / 1000))
            : 900;
          await this.redis.revokeJti(decoded.jti, remaining);
        }
      } catch {
        // Ignore malformed tokens during logout
      }
    }
    return { success: true };
  }

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { healthProfile: true },
    });
    if (!user) throw new UnauthorizedException('User not found');
    return this.sanitizeUser(user);
  }

  private async generateTokens(userId: string, email: string, role: string) {
    const accessExpiresIn = this.configService.get<string>('JWT_EXPIRES_IN') || '15m';
    const refreshExpiresIn = this.configService.get<string>('JWT_REFRESH_EXPIRES_IN') || '7d';

    const accessToken = this.jwtService.sign(
      { sub: userId, email, role, type: 'access', jti: randomUUID() },
      { expiresIn: accessExpiresIn },
    );
    const refreshToken = this.jwtService.sign(
      { sub: userId, email, role, type: 'refresh', jti: randomUUID() },
      { expiresIn: refreshExpiresIn },
    );

    await this.prisma.refreshToken.create({
      data: {
        userId,
        token: refreshToken,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    return { accessToken, refreshToken };
  }

  private sanitizeUser(user: User & { healthProfile?: unknown }) {
    const { passwordHash: _passwordHash, ...rest } = user;
    return rest;
  }
}
