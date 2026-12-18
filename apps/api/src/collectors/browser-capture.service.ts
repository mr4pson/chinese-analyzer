import { Injectable, NotFoundException } from '@nestjs/common';
import {
  BrowserCapturePayloadDto,
  BrowserCaptureResultDto,
  CapturedListingItemDto,
  PartCategory,
  PartCondition,
  PartLookupDto,
  RecentCaptureItemDto,
  RecordViewsSignalPayloadDto,
  UpdateLiquidityPayloadDto,
  UpdateLiquidityResultDto,
} from '@chinese-analyzer/shared';
import { PrismaService } from '../prisma/prisma.service';
import { OemTextParserService } from './oem-text-parser.service';

export interface CleanedCaptureStats {
  itemsUsed: number;
  trapsFiltered: number;
  outliersFiltered: number;
  medianPrice: number;
  minPrice: number;
  listingsInStock: number;
  listingsOnOrder: number;
  avgViewsPerDay: number | null;
  dominantCondition: PartCondition;
  bestUrl: string;
  listingIds: string[];
}

export interface TurnoverDiffEstimate {
  disappearedListings: number;
  trackedDays: number;
  estimatedDaysToSell: number;
}

export function extractListingId(
  externalId?: string,
  url?: string,
): string | null {
  const cleanExt = (externalId ?? '').trim();
  if (/^\d{7,14}$/.test(cleanExt)) return cleanExt;
  if (!url) return null;
  const match = url.match(/_(\d{7,14})(?:[/?#]|$)/);
  return match ? match[1] : null;
}

/**
 * Estimates real market turnover by comparing Avito listing IDs across
 * two snapshots taken at least 24 hours apart.
 * Disappeared listings are treated as sold/withdrawn sales velocity signals.
 */
export function estimateTurnoverFromDiff(
  prevIds: string[],
  prevCapturedAt: Date,
  currIds: string[],
  now = new Date(),
): TurnoverDiffEstimate | null {
  if (prevIds.length < 2 || currIds.length === 0) return null;
  const elapsedDays = (now.getTime() - prevCapturedAt.getTime()) / 86_400_000;
  if (elapsedDays < 1) return null;

  const currSet = new Set(currIds);
  const disappearedListings = prevIds.filter((id) => !currSet.has(id)).length;
  const trackedDays = Math.round(elapsedDays * 10) / 10;

  if (disappearedListings > 0) {
    const rawDays = elapsedDays * (prevIds.length / disappearedListings);
    return {
      disappearedListings,
      trackedDays,
      estimatedDaysToSell: Math.max(2, Math.min(90, Math.round(rawDays))),
    };
  }

  // If >= 5 days passed and ZERO listings disappeared, treat as slow-moving stock
  if (elapsedDays >= 5) {
    return {
      disappearedListings: 0,
      trackedDays,
      estimatedDaysToSell: Math.max(30, Math.min(90, Math.round(elapsedDays * 3))),
    };
  }

  return null;
}

function median(sortedAsc: number[]): number {
  if (sortedAsc.length === 0) return 0;
  const mid = Math.floor(sortedAsc.length / 2);
  if (sortedAsc.length % 2 === 1) {
    return sortedAsc[mid];
  }
  return (sortedAsc[mid - 1] + sortedAsc[mid]) / 2;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

@Injectable()
export class BrowserCaptureService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parser: OemTextParserService,
  ) {}

  /**
   * Pure statistical cleaner:
   * 1. Rejects accessory traps (灯罩, 支架, стекло фары, ремкомплект, etc.)
   * 2. Rejects extreme bait-low prices (< 30% of raw median) and absurdly high outliers (> 350% of median)
   * 3. Computes median, min, in-stock vs on-order counts, and dominant condition.
   */
  cleanItems(
    items: CapturedListingItemDto[],
    forcedCondition?: PartCondition,
  ): CleanedCaptureStats {
    let trapsFiltered = 0;
    const valid: Array<{
      item: CapturedListingItemDto;
      condition: PartCondition;
    }> = [];

    for (const item of items) {
      if (!Number.isFinite(item.price) || item.price <= 0) continue;
      const signals = this.parser.parse(item.title ?? '');
      if (!signals.isCompleteAssembly) {
        trapsFiltered += 1;
        continue;
      }
      const itemCondition: PartCondition =
        item.condition === 'used' || signals.detectedCondition === 'used'
          ? 'used'
          : (item.condition ?? signals.detectedCondition);
      if (forcedCondition && itemCondition !== forcedCondition) {
        const hasExplicitNonDefault = itemCondition !== 'oem_new';
        if (hasExplicitNonDefault) continue;
      }
      valid.push({ item, condition: itemCondition });
    }

    if (valid.length === 0) {
      return {
        itemsUsed: 0,
        trapsFiltered,
        outliersFiltered: 0,
        medianPrice: 0,
        minPrice: 0,
        listingsInStock: 0,
        listingsOnOrder: 0,
        avgViewsPerDay: null,
        dominantCondition: forcedCondition ?? 'oem_new',
        bestUrl: '',
        listingIds: [],
      };
    }

    const rawSorted = valid.map((v) => v.item.price).sort((a, b) => a - b);
    const rawMedian = median(rawSorted);

    let outliersFiltered = 0;
    const cleaned =
      valid.length >= 3
        ? valid.filter((v) => {
            const tooLow = v.item.price < rawMedian * 0.3;
            const tooHigh = v.item.price > rawMedian * 3.5;
            if (tooLow || tooHigh) {
              outliersFiltered += 1;
              return false;
            }
            return true;
          })
        : valid;

    const finalPool = cleaned.length > 0 ? cleaned : valid;
    const prices = finalPool.map((v) => v.item.price).sort((a, b) => a - b);

    let listingsInStock = 0;
    let listingsOnOrder = 0;
    const viewsList: number[] = [];
    const conditionCounts: Record<PartCondition, number> = {
      oem_new: 0,
      aftermarket: 0,
      used: 0,
    };

    for (const entry of finalPool) {
      conditionCounts[entry.condition] += 1;
      const isOrder =
        entry.item.inStock === false ||
        (entry.item.deliveryDays !== undefined && entry.item.deliveryDays >= 7);
      if (isOrder) {
        listingsOnOrder += 1;
      } else {
        listingsInStock += 1;
      }
      if (
        entry.item.viewsToday !== undefined &&
        Number.isFinite(entry.item.viewsToday) &&
        entry.item.viewsToday >= 0
      ) {
        viewsList.push(entry.item.viewsToday);
      }
    }

    let dominantCondition: PartCondition = forcedCondition ?? 'oem_new';
    if (!forcedCondition) {
      dominantCondition = (
        Object.entries(conditionCounts).sort((a, b) => b[1] - a[1])[0]?.[0] as PartCondition
      ) ?? 'oem_new';
    }

    const avgViewsPerDay =
      viewsList.length > 0
        ? round2(viewsList.reduce((acc, v) => acc + v, 0) / viewsList.length)
        : null;

    // Pick URL of item closest to 35th percentile (realistic representative listing)
    const targetIdx = Math.floor(prices.length * 0.35);
    const targetPrice = prices[targetIdx] ?? prices[0];
    const repEntry = finalPool.find((e) => e.item.price === targetPrice) ?? finalPool[0];

    const listingIdSet = new Set<string>();
    for (const entry of finalPool) {
      const id = extractListingId(entry.item.externalId, entry.item.url);
      if (id) listingIdSet.add(id);
    }

    return {
      itemsUsed: finalPool.length,
      trapsFiltered,
      outliersFiltered,
      medianPrice: round2(median(prices)),
      minPrice: round2(prices[0]),
      listingsInStock,
      listingsOnOrder,
      avgViewsPerDay,
      dominantCondition,
      bestUrl: repEntry?.item.url ?? '',
      listingIds: Array.from(listingIdSet).slice(0, 60),
    };
  }

  async lookupByOem(rawOem: string): Promise<PartLookupDto> {
    const oem = rawOem.trim().toUpperCase();
    if (!oem) return { found: false };

    const part = await this.prisma.part.findFirst({
      where: {
        OR: [
          { oemNumber: { equals: oem, mode: 'insensitive' } },
          { crossNumbers: { has: oem } },
        ],
      },
      include: {
        vehicle: true,
        ruSnapshots: { orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }], take: 1 },
        cnQuotes: {
          where: { isCompleteAssembly: true },
          orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
          take: 1,
        },
      },
    });

    if (!part) return { found: false, oemNumber: oem };

    return {
      found: true,
      partId: part.id,
      oemNumber: part.oemNumber,
      vehicleLabel: `${part.vehicle.brand} ${part.vehicle.model}`,
      brand: part.vehicle.brand,
      model: part.vehicle.model,
      nameRu: part.nameRu,
      nameCn: part.nameCn,
      latestRuMedianRub: part.ruSnapshots[0]?.medianPriceRub ?? null,
      latestCnPriceCny: part.cnQuotes[0]?.unitPriceCny ?? null,
    };
  }

  async ingestCapture(
    payload: BrowserCapturePayloadDto,
  ): Promise<BrowserCaptureResultDto> {
    const isRuMarket = payload.source === 'avito' || payload.source === 'zzap';
    const currency: 'RUB' | 'CNY' = isRuMarket ? 'RUB' : 'CNY';

    const cleaned = this.cleanItems(payload.items ?? [], payload.condition);

    // Determine OEM from explicit field -> query -> item titles
    let oem = payload.oemNumber?.trim().toUpperCase() || null;
    if (!oem) {
      const fromQuery = this.parser.extractOems(payload.query ?? '');
      if (fromQuery.length > 0) {
        oem = fromQuery[0];
      }
    }
    if (!oem) {
      for (const it of payload.items ?? []) {
        const found = this.parser.extractOems(it.title ?? '');
        if (found.length > 0) {
          oem = found[0];
          break;
        }
      }
    }

    if (cleaned.itemsUsed === 0) {
      return {
        saved: false,
        matchedExistingPart: false,
        partId: null,
        vehicleLabel: null,
        oemNumber: oem,
        source: payload.source,
        condition: cleaned.dominantCondition,
        currency,
        itemsReceived: payload.items?.length ?? 0,
        itemsUsed: 0,
        trapsFiltered: cleaned.trapsFiltered,
        outliersFiltered: cleaned.outliersFiltered,
        medianPrice: 0,
        minPrice: 0,
        listingsInStock: 0,
        listingsOnOrder: 0,
        avgViewsPerDay: null,
        message:
          'Не найдено валидных карточек с ценой после фильтрации ловушек. Убедитесь, что на странице загружена выдача с ценами.',
      };
    }

    // Try matching existing Part in PostgreSQL
    let existingPart = oem
      ? await this.prisma.part.findFirst({
          where: {
            OR: [
              { oemNumber: { equals: oem, mode: 'insensitive' } },
              { crossNumbers: { has: oem } },
            ],
          },
          include: { vehicle: true },
        })
      : null;

    let matchedExistingPart = Boolean(existingPart);

    // If not found in DB, create if user supplied brand + model + oem
    if (!existingPart && oem && payload.brand?.trim() && payload.model?.trim()) {
      const vehicle = await this.prisma.vehicle.upsert({
        where: {
          brand_model: {
            brand: payload.brand.trim(),
            model: payload.model.trim(),
          },
        },
        update: {},
        create: {
          brand: payload.brand.trim(),
          model: payload.model.trim(),
          cnName: payload.model.trim(),
          segment: 'premium',
          fleetSizeRf: 20_000,
          avgAgeYears: 2.0,
        },
      });

      existingPart = await this.prisma.part.upsert({
        where: {
          vehicleId_oemNumber: { vehicleId: vehicle.id, oemNumber: oem },
        },
        update: {},
        create: {
          vehicleId: vehicle.id,
          oemNumber: oem,
          nameRu:
            payload.nameRu?.trim() ||
            payload.items[0]?.title?.slice(0, 80) ||
            `Запчасть ${oem}`,
          nameCn: payload.nameCn?.trim() || (isRuMarket ? '' : payload.query),
          category: (payload.category as PartCategory) ?? 'electronics',
          weightKg: payload.weightKg ?? 0.8,
          lengthCm: 22,
          widthCm: 16,
          heightCm: 12,
          isFragile: false,
          b2bStoDemand: 'medium',
          notes: `Добавлено из браузера (${payload.source})`,
        },
        include: { vehicle: true },
      });
    }

    if (!existingPart) {
      return {
        saved: false,
        matchedExistingPart: false,
        partId: null,
        vehicleLabel: null,
        oemNumber: oem,
        source: payload.source,
        condition: cleaned.dominantCondition,
        currency,
        itemsReceived: payload.items.length,
        itemsUsed: cleaned.itemsUsed,
        trapsFiltered: cleaned.trapsFiltered,
        outliersFiltered: cleaned.outliersFiltered,
        medianPrice: cleaned.medianPrice,
        minPrice: cleaned.minPrice,
        listingsInStock: cleaned.listingsInStock,
        listingsOnOrder: cleaned.listingsOnOrder,
        avgViewsPerDay: cleaned.avgViewsPerDay,
        message: oem
          ? `OEM ${oem} ещё нет в каталоге. Укажите Марку и Модель в окне расширения, чтобы создать позицию и сохранить замер.`
          : 'OEM-артикул не распознан автоматически. Укажите OEM, Марку и Модель в окне расширения.',
      };
    }

    let turnoverDiff: TurnoverDiffEstimate | null = null;

    if (isRuMarket) {
      const prevSnapshots = await this.prisma.ruMarketSnapshot.findMany({
        where: {
          partId: existingPart.id,
          condition: cleaned.dominantCondition,
        },
        orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
        take: 10,
      });

      const latestPrev = prevSnapshots[0];
      const oneDayAgoMs = Date.now() - 86_400_000;
      const baselineForDiff = prevSnapshots.find(
        (s) =>
          s.source === payload.source &&
          s.listingIds.length >= 2 &&
          s.capturedAt.getTime() <= oneDayAgoMs,
      );

      if (baselineForDiff && cleaned.listingIds.length > 0) {
        turnoverDiff = estimateTurnoverFromDiff(
          baselineForDiff.listingIds,
          baselineForDiff.capturedAt,
          cleaned.listingIds,
        );
      }

      const preservedVerified = Boolean(latestPrev?.demandVerified);
      const demandVerified = Boolean(
        preservedVerified ||
          cleaned.avgViewsPerDay !== null ||
          turnoverDiff !== null,
      );

      await this.prisma.ruMarketSnapshot.create({
        data: {
          partId: existingPart.id,
          source: payload.source,
          condition: cleaned.dominantCondition,
          medianPriceRub: cleaned.medianPrice,
          minPriceRub: cleaned.minPrice,
          listingsInStock: cleaned.listingsInStock,
          listingsOnOrder: cleaned.listingsOnOrder,
          avgViewsPerDay:
            cleaned.avgViewsPerDay ??
            (preservedVerified ? latestPrev.avgViewsPerDay : 15),
          avgDaysToSell:
            turnoverDiff?.estimatedDaysToSell ??
            (preservedVerified ? latestPrev.avgDaysToSell : 14),
          wordstatMonthly: preservedVerified ? latestPrev.wordstatMonthly : 350,
          listingIds: cleaned.listingIds,
          demandVerified,
          dataQuality: 'manual_verified',
        },
      });
    } else {
      await this.prisma.cnMarketQuote.create({
        data: {
          partId: existingPart.id,
          source: payload.source,
          condition: cleaned.dominantCondition,
          unitPriceCny: cleaned.medianPrice,
          domesticShippingCny: 18,
          moq: 1,
          sellerRating: 4.8,
          isCompleteAssembly: true,
          url: cleaned.bestUrl || payload.pageUrl,
          dataQuality: 'manual_verified',
        },
      });
    }

    const vehicleLabel = `${existingPart.vehicle.brand} ${existingPart.vehicle.model}`;
    const diffSuffix = turnoverDiff
      ? ` Оборот по исчезнувшим объявлениям: −${turnoverDiff.disappearedListings} за ${turnoverDiff.trackedDays} дн. (~${turnoverDiff.estimatedDaysToSell} дн. до продажи).`
      : '';
    return {
      saved: true,
      matchedExistingPart,
      partId: existingPart.id,
      vehicleLabel,
      oemNumber: existingPart.oemNumber,
      source: payload.source,
      condition: cleaned.dominantCondition,
      currency,
      itemsReceived: payload.items.length,
      itemsUsed: cleaned.itemsUsed,
      trapsFiltered: cleaned.trapsFiltered,
      outliersFiltered: cleaned.outliersFiltered,
      medianPrice: cleaned.medianPrice,
      minPrice: cleaned.minPrice,
      listingsInStock: cleaned.listingsInStock,
      listingsOnOrder: cleaned.listingsOnOrder,
      avgViewsPerDay: cleaned.avgViewsPerDay,
      ...(turnoverDiff
        ? {
            disappearedListings: turnoverDiff.disappearedListings,
            trackedDays: turnoverDiff.trackedDays,
            estimatedDaysToSell: turnoverDiff.estimatedDaysToSell,
          }
        : {}),
      message: `Сохранено в PostgreSQL для ${vehicleLabel} (${existingPart.oemNumber}) как manual_verified!${diffSuffix}`,
    };
  }

  async getRecentCaptures(limit = 15): Promise<RecentCaptureItemDto[]> {
    const [ruRows, cnRows] = await Promise.all([
      this.prisma.ruMarketSnapshot.findMany({
        where: { dataQuality: { not: 'demo_seed' } },
        orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
        take: limit,
        include: { part: { include: { vehicle: true } } },
      }),
      this.prisma.cnMarketQuote.findMany({
        where: { dataQuality: { not: 'demo_seed' } },
        orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
        take: limit,
        include: { part: { include: { vehicle: true } } },
      }),
    ]);

    const items: RecentCaptureItemDto[] = [
      ...ruRows.map((r) => ({
        id: r.id,
        market: 'ru' as const,
        source: r.source,
        oemNumber: r.part.oemNumber,
        vehicleLabel: `${r.part.vehicle.brand} ${r.part.vehicle.model}`,
        partNameRu: r.part.nameRu,
        condition: r.condition,
        price: r.medianPriceRub,
        currency: 'RUB' as const,
        meta: `${r.listingsInStock} в нал. / ${r.listingsOnOrder} под заказ`,
        dataQuality: r.dataQuality,
        capturedAt: r.capturedAt.toISOString(),
      })),
      ...cnRows.map((c) => ({
        id: c.id,
        market: 'cn' as const,
        source: c.source,
        oemNumber: c.part.oemNumber,
        vehicleLabel: `${c.part.vehicle.brand} ${c.part.vehicle.model}`,
        partNameRu: c.part.nameRu,
        condition: c.condition,
        price: c.unitPriceCny,
        currency: 'CNY' as const,
        meta: `MOQ ${c.moq} | дост. ¥${c.domesticShippingCny}`,
        dataQuality: c.dataQuality,
        capturedAt: c.capturedAt.toISOString(),
      })),
    ];

    return items
      .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
      .slice(0, limit);
  }

  async deleteCapture(
    market: 'ru' | 'cn',
    id: number,
  ): Promise<{ deleted: boolean }> {
    if (market === 'ru') {
      const res = await this.prisma.ruMarketSnapshot.deleteMany({
        where: { id, dataQuality: { not: 'demo_seed' } },
      });
      return { deleted: res.count > 0 };
    }
    const res = await this.prisma.cnMarketQuote.deleteMany({
      where: { id, dataQuality: { not: 'demo_seed' } },
    });
    return { deleted: res.count > 0 };
  }

  async deletePart(partId: number): Promise<{ deleted: boolean }> {
    const res = await this.prisma.part.deleteMany({
      where: { id: partId },
    });
    return { deleted: res.count > 0 };
  }

  async updatePartLiquidity(
    partId: number,
    dto: UpdateLiquidityPayloadDto,
  ): Promise<UpdateLiquidityResultDto> {
    const part = await this.prisma.part.findUnique({
      where: { id: partId },
      include: {
        vehicle: true,
        ruSnapshots: {
          orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
          take: 10,
        },
      },
    });
    if (!part) {
      throw new NotFoundException(`Позиция #${partId} не найдена`);
    }

    const targetSnapshot =
      (dto.condition
        ? part.ruSnapshots.find((s) => s.condition === dto.condition)
        : undefined) ?? part.ruSnapshots[0];

    if (!targetSnapshot) {
      throw new NotFoundException(
        `У позиции ${part.oemNumber} нет РФ-снимка для обновления ликвидности`,
      );
    }

    const updatedSnap = await this.prisma.ruMarketSnapshot.update({
      where: { id: targetSnapshot.id },
      data: {
        ...(dto.avgViewsPerDay !== undefined
          ? { avgViewsPerDay: dto.avgViewsPerDay }
          : {}),
        ...(dto.avgDaysToSell !== undefined
          ? { avgDaysToSell: dto.avgDaysToSell }
          : {}),
        ...(dto.wordstatMonthly !== undefined
          ? { wordstatMonthly: Math.round(dto.wordstatMonthly) }
          : {}),
        demandVerified: true,
      },
    });

    let b2bStoDemand = part.b2bStoDemand;
    if (dto.b2bStoDemand && dto.b2bStoDemand !== part.b2bStoDemand) {
      await this.prisma.part.update({
        where: { id: part.id },
        data: { b2bStoDemand: dto.b2bStoDemand },
      });
      b2bStoDemand = dto.b2bStoDemand;
    }

    let fleetSizeRf = part.vehicle.fleetSizeRf;
    if (dto.fleetSizeRf !== undefined && dto.fleetSizeRf !== fleetSizeRf) {
      await this.prisma.vehicle.update({
        where: { id: part.vehicleId },
        data: { fleetSizeRf: Math.round(dto.fleetSizeRf) },
      });
      fleetSizeRf = Math.round(dto.fleetSizeRf);
    }

    return {
      updated: true,
      partId: part.id,
      snapshotId: updatedSnap.id,
      demandVerified: updatedSnap.demandVerified,
      avgViewsPerDay: updatedSnap.avgViewsPerDay,
      avgDaysToSell: updatedSnap.avgDaysToSell,
      wordstatMonthly: updatedSnap.wordstatMonthly,
      b2bStoDemand,
      fleetSizeRf,
    };
  }

  async recordViewsSignal(
    dto: RecordViewsSignalPayloadDto,
  ): Promise<UpdateLiquidityResultDto> {
    const oem = dto.oemNumber.trim().toUpperCase();
    const part = await this.prisma.part.findFirst({
      where: {
        OR: [
          { oemNumber: { equals: oem, mode: 'insensitive' } },
          { crossNumbers: { has: oem } },
        ],
      },
      include: {
        vehicle: true,
        ruSnapshots: {
          orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
          take: 10,
        },
      },
    });

    if (!part) {
      throw new NotFoundException(
        `OEM ${oem} не найден в базе. Сначала сохраните позицию через Discovery или Точный OEM.`,
      );
    }

    const targetSnapshot =
      (dto.condition
        ? part.ruSnapshots.find((s) => s.condition === dto.condition)
        : undefined) ?? part.ruSnapshots[0];

    if (!targetSnapshot) {
      throw new NotFoundException(
        `У OEM ${oem} нет РФ-снимка для записи просмотров.`,
      );
    }

    // If views were already verified earlier, average with the new sample; otherwise replace placeholder
    const nextViews =
      targetSnapshot.demandVerified && targetSnapshot.avgViewsPerDay > 0
        ? Math.round(((targetSnapshot.avgViewsPerDay + dto.viewsToday) / 2) * 10) / 10
        : Math.round(dto.viewsToday * 10) / 10;

    return this.updatePartLiquidity(part.id, {
      avgViewsPerDay: nextViews,
      condition: targetSnapshot.condition,
    });
  }
}
