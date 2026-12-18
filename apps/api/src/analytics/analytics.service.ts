import { Injectable } from '@nestjs/common';
import {
  AnalyzeResponseDto,
  CnQuoteDto,
  DataQuality,
  DbStatsDto,
  DEFAULT_ECONOMICS_CONFIG,
  EconomicsConfigDto,
  PartCategory,
  PartCondition,
  PartDto,
  RuSnapshotDto,
  VehicleDto,
} from '@chinese-analyzer/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PortfolioService } from '../portfolio/portfolio.service';
import { MarketPairInput, ScoringService } from '../scoring/scoring.service';
import { AnalyzeQueryDto } from './dto/analyze-query.dto';
import { CreateQuoteDto } from './dto/create-quote.dto';

const QUALITY_RANK: Record<DataQuality, number> = {
  api_live: 3,
  manual_verified: 2,
  demo_seed: 1,
};

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scoringService: ScoringService,
    private readonly portfolioService: PortfolioService,
  ) {}

  async getStats(): Promise<DbStatsDto> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        vehicles: number;
        parts: number;
        ru_snapshots: number;
        cn_quotes: number;
        verified_ru: number;
        verified_cn: number;
      }>
    >`
      SELECT
        (SELECT COUNT(*)::int FROM vehicles) AS vehicles,
        (SELECT COUNT(*)::int FROM parts) AS parts,
        (SELECT COUNT(*)::int FROM ru_market_snapshots) AS ru_snapshots,
        (SELECT COUNT(*)::int FROM cn_market_quotes) AS cn_quotes,
        (SELECT COUNT(*)::int FROM ru_market_snapshots WHERE data_quality <> 'demo_seed') AS verified_ru,
        (SELECT COUNT(*)::int FROM cn_market_quotes WHERE data_quality <> 'demo_seed') AS verified_cn
    `;
    const r = rows[0];
    return {
      vehicles: Number(r?.vehicles ?? 0),
      parts: Number(r?.parts ?? 0),
      ruSnapshots: Number(r?.ru_snapshots ?? 0),
      cnQuotes: Number(r?.cn_quotes ?? 0),
      verifiedRu: Number(r?.verified_ru ?? 0),
      verifiedCn: Number(r?.verified_cn ?? 0),
    };
  }

  async analyze(query: AnalyzeQueryDto): Promise<AnalyzeResponseDto> {
    const config: EconomicsConfigDto = {
      ...DEFAULT_ECONOMICS_CONFIG,
      ...(query.budget !== undefined ? { totalBudgetRub: query.budget } : {}),
      ...(query.cnyRate !== undefined ? { cnyRubRate: query.cnyRate } : {}),
      ...(query.usdRate !== undefined ? { usdRubRate: query.usdRate } : {}),
      ...(query.cargoRate !== undefined
        ? { cargoRateUsdPerKg: query.cargoRate }
        : {}),
      ...(query.logisticsMode ? { logisticsMode: query.logisticsMode } : {}),
      ...(query.salesChannel ? { salesChannel: query.salesChannel } : {}),
      ...(query.taxPct !== undefined ? { taxPct: query.taxPct } : {}),
    };

    const verifiedOnly =
      query.verifiedOnly === '1' || query.verifiedOnly === 'true';

    // Run sequentially on 1 connection to avoid exhausting the Prisma connection pool
    const stats = await this.getStats();
    const vehiclesRows = await this.prisma.vehicle.findMany({
      orderBy: [{ brand: 'asc' }, { model: 'asc' }],
    });
    const partsRows = await this.prisma.part.findMany({
      where: {
        ...(query.category ? { category: query.category as PartCategory } : {}),
        ...(query.brand
          ? {
              vehicle: {
                brand: { equals: query.brand, mode: 'insensitive' },
              },
            }
          : {}),
      },
      include: {
        vehicle: true,
        ruSnapshots: {
          where: verifiedOnly
            ? { dataQuality: { in: ['manual_verified', 'api_live'] } }
            : undefined,
          orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
        },
        cnQuotes: {
          where: {
            isCompleteAssembly: true,
            ...(verifiedOnly
              ? { dataQuality: { in: ['manual_verified', 'api_live'] } }
              : {}),
          },
          orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
        },
      },
    });

    const pairs: MarketPairInput[] = [];

    for (const row of partsRows) {
      const conditions = new Set<PartCondition>(
        row.ruSnapshots.map((s) => s.condition as PartCondition),
      );

      for (const condition of conditions) {
        const bestRu = [...row.ruSnapshots]
          .filter((s) => s.condition === condition)
          .sort(
            (a, b) =>
              QUALITY_RANK[b.dataQuality as DataQuality] -
                QUALITY_RANK[a.dataQuality as DataQuality] ||
              b.capturedAt.getTime() - a.capturedAt.getTime() ||
              b.id - a.id,
          )[0];

        const bestCn = [...row.cnQuotes]
          .filter((q) => q.condition === condition)
          .sort(
            (a, b) =>
              QUALITY_RANK[b.dataQuality as DataQuality] -
                QUALITY_RANK[a.dataQuality as DataQuality] ||
              b.capturedAt.getTime() - a.capturedAt.getTime() ||
              a.unitPriceCny +
                a.domesticShippingCny -
                (b.unitPriceCny + b.domesticShippingCny),
          )[0];

        if (!bestRu || !bestCn) continue;

        const vehicle: VehicleDto = {
          id: row.vehicle.id,
          brand: row.vehicle.brand,
          model: row.vehicle.model,
          cnName: row.vehicle.cnName,
          segment: row.vehicle.segment,
          fleetSizeRf: row.vehicle.fleetSizeRf,
          avgAgeYears: row.vehicle.avgAgeYears,
        };
        const part: PartDto = {
          id: row.id,
          vehicleId: row.vehicleId,
          oemNumber: row.oemNumber,
          nameRu: row.nameRu,
          nameCn: row.nameCn,
          category: row.category,
          weightKg: row.weightKg,
          lengthCm: row.lengthCm,
          widthCm: row.widthCm,
          heightCm: row.heightCm,
          isFragile: row.isFragile,
          b2bStoDemand: row.b2bStoDemand,
          crossNumbers: row.crossNumbers,
          notes: row.notes,
        };
        const ruSnapshot: RuSnapshotDto = {
          id: bestRu.id,
          partId: bestRu.partId,
          source: bestRu.source,
          condition: bestRu.condition,
          capturedAt: bestRu.capturedAt.toISOString(),
          medianPriceRub: bestRu.medianPriceRub,
          minPriceRub: bestRu.minPriceRub,
          listingsInStock: bestRu.listingsInStock,
          listingsOnOrder: bestRu.listingsOnOrder,
          avgViewsPerDay: bestRu.avgViewsPerDay,
          avgDaysToSell: bestRu.avgDaysToSell,
          wordstatMonthly: bestRu.wordstatMonthly,
          demandVerified: bestRu.demandVerified,
          trackedListingCount: bestRu.listingIds.length,
          dataQuality: bestRu.dataQuality,
        };
        const cnQuote: CnQuoteDto = {
          id: bestCn.id,
          partId: bestCn.partId,
          source: bestCn.source,
          condition: bestCn.condition,
          capturedAt: bestCn.capturedAt.toISOString(),
          unitPriceCny: bestCn.unitPriceCny,
          domesticShippingCny: bestCn.domesticShippingCny,
          moq: bestCn.moq,
          sellerRating: bestCn.sellerRating,
          isCompleteAssembly: bestCn.isCompleteAssembly,
          url: bestCn.url,
          dataQuality: bestCn.dataQuality,
        };

        pairs.push({ vehicle, part, ruSnapshot, cnQuote });
      }
    }

    const opportunities = this.scoringService.rankOpportunities(pairs, config);
    const portfolio = this.portfolioService.buildPlan(opportunities, {
      totalBudgetRub: config.totalBudgetRub,
    });

    return {
      stats,
      config,
      vehicles: vehiclesRows.map((v) => ({
        brand: v.brand,
        model: v.model,
        cnName: v.cnName,
      })),
      opportunities,
      portfolio,
    };
  }

  async createManualQuote(dto: CreateQuoteDto): Promise<{ partId: number }> {
    const vehicle = await this.prisma.vehicle.upsert({
      where: {
        brand_model: {
          brand: dto.brand.trim(),
          model: dto.model.trim(),
        },
      },
      update: {
        ...(dto.cnName ? { cnName: dto.cnName.trim() } : {}),
        ...(dto.segment ? { segment: dto.segment } : {}),
        ...(dto.fleetSizeRf !== undefined
          ? { fleetSizeRf: dto.fleetSizeRf }
          : {}),
        ...(dto.avgAgeYears !== undefined
          ? { avgAgeYears: dto.avgAgeYears }
          : {}),
      },
      create: {
        brand: dto.brand.trim(),
        model: dto.model.trim(),
        cnName: dto.cnName?.trim() || dto.model.trim(),
        segment: dto.segment ?? 'premium',
        fleetSizeRf: dto.fleetSizeRf ?? 20_000,
        avgAgeYears: dto.avgAgeYears ?? 2.0,
      },
    });

    const normalizedOem = dto.oemNumber.trim().toUpperCase();
    const part = await this.prisma.part.upsert({
      where: {
        vehicleId_oemNumber: {
          vehicleId: vehicle.id,
          oemNumber: normalizedOem,
        },
      },
      update: {
        nameRu: dto.nameRu.trim(),
        ...(dto.nameCn !== undefined ? { nameCn: dto.nameCn.trim() } : {}),
        ...(dto.category ? { category: dto.category } : {}),
        ...(dto.weightKg !== undefined ? { weightKg: dto.weightKg } : {}),
        ...(dto.lengthCm !== undefined ? { lengthCm: dto.lengthCm } : {}),
        ...(dto.widthCm !== undefined ? { widthCm: dto.widthCm } : {}),
        ...(dto.heightCm !== undefined ? { heightCm: dto.heightCm } : {}),
        ...(dto.isFragile !== undefined ? { isFragile: dto.isFragile } : {}),
        ...(dto.b2bStoDemand ? { b2bStoDemand: dto.b2bStoDemand } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes.trim() } : {}),
      },
      create: {
        vehicleId: vehicle.id,
        oemNumber: normalizedOem,
        nameRu: dto.nameRu.trim(),
        nameCn: dto.nameCn?.trim() ?? '',
        category: dto.category ?? 'sensors',
        weightKg: dto.weightKg ?? 0.5,
        lengthCm: dto.lengthCm ?? 20,
        widthCm: dto.widthCm ?? 15,
        heightCm: dto.heightCm ?? 10,
        isFragile: dto.isFragile ?? false,
        b2bStoDemand: dto.b2bStoDemand ?? 'high',
        notes: dto.notes?.trim() ?? '',
      },
    });

    const condition: PartCondition = dto.condition ?? 'oem_new';

    await this.prisma.$transaction([
      this.prisma.ruMarketSnapshot.create({
        data: {
          partId: part.id,
          source: dto.ruSource?.trim() || 'avito',
          condition,
          medianPriceRub: dto.ruMedianPriceRub,
          minPriceRub: dto.ruMinPriceRub ?? dto.ruMedianPriceRub * 0.9,
          listingsInStock: dto.listingsInStock ?? 2,
          listingsOnOrder: dto.listingsOnOrder ?? 6,
          avgViewsPerDay: dto.avgViewsPerDay ?? 18,
          avgDaysToSell: dto.avgDaysToSell ?? 14,
          wordstatMonthly: dto.wordstatMonthly ?? 350,
          demandVerified: Boolean(
            dto.avgViewsPerDay !== undefined ||
              dto.wordstatMonthly !== undefined ||
              dto.avgDaysToSell !== undefined,
          ),
          dataQuality: 'manual_verified',
        },
      }),
      this.prisma.cnMarketQuote.create({
        data: {
          partId: part.id,
          source: dto.cnSource?.trim() || '1688',
          condition,
          unitPriceCny: dto.cnUnitPriceCny,
          domesticShippingCny: dto.cnDomesticShippingCny ?? 15,
          moq: dto.moq ?? 1,
          sellerRating: dto.sellerRating ?? 4.9,
          isCompleteAssembly: true,
          url: dto.cnUrl?.trim() ?? '',
          dataQuality: 'manual_verified',
        },
      }),
    ]);

    return { partId: part.id };
  }
}
