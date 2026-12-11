import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PackageCategory, PackageQueryDto } from './dto/package-query.dto';
import { scorePackagesForProfile } from '../../common/utils/cycle.util';
import { RedisService } from '../../redis/redis.service';

@Injectable()
export class PackagesService {
  private readonly cacheTtlSeconds = 300;

  constructor(
    private prisma: PrismaService,
    @Optional() private redis?: RedisService,
  ) {}

  async findAll(query: PackageQueryDto) {
    const cacheKey = `packages:list:${JSON.stringify({
      category: query.category || '',
      lifeStage: query.lifeStage || '',
      gender: query.gender || '',
      search: query.search || '',
    })}`;

    const cached = await this.redis?.getJson(cacheKey);
    if (cached) return cached;

    const where: Prisma.TestPackageWhereInput = { isActive: true };
    if (query.category) where.category = query.category;
    if (query.lifeStage) where.targetLifeStages = { has: query.lifeStage };
    if (query.gender) where.targetGenders = { has: query.gender };
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const results = await this.prisma.testPackage.findMany({
      where,
      orderBy: { sortOrder: 'asc' },
    });
    if (results.length > 0) {
      await this.redis?.setJson(cacheKey, results, this.cacheTtlSeconds);
    }
    return results;
  }

  async findWomensHealth() {
    const cacheKey = 'packages:womens-health';
    const cached = await this.redis?.getJson(cacheKey);
    if (cached) return cached;

    const results = await this.prisma.testPackage.findMany({
      where: {
        isActive: true,
        category: {
          in: [
            PackageCategory.WOMENS_HEALTH,
            PackageCategory.FERTILITY,
            PackageCategory.PREGNANCY,
            PackageCategory.MENOPAUSE,
          ],
        },
      },
      orderBy: { sortOrder: 'asc' },
    });
    if (results.length > 0) {
      await this.redis?.setJson(cacheKey, results, this.cacheTtlSeconds);
    }
    return results;
  }

  async findByCode(code: string) {
    const cacheKey = `packages:code:${code}`;
    const cached = await this.redis?.getJson(cacheKey);
    if (cached) return cached;

    const pkg = await this.prisma.testPackage.findUnique({ where: { code } });
    if (!pkg) {
      throw new NotFoundException(`Package with code "${code}" not found`);
    }
    await this.redis?.setJson(cacheKey, pkg, this.cacheTtlSeconds);
    return pkg;
  }

  async getRecommended(userId: string) {
    const profile = await this.prisma.userHealthProfile.findUnique({ where: { userId } });
    if (!profile) {
      return this.findAll({});
    }

    const packages = await this.prisma.testPackage.findMany({
      where: {
        isActive: true,
        OR: [
          { targetLifeStages: { hasSome: profile.lifeStage ? [profile.lifeStage] : [] } },
          { targetGenders: { has: profile.gender } },
        ],
      },
      orderBy: { sortOrder: 'asc' },
    });

    return scorePackagesForProfile(packages, profile);
  }
}
