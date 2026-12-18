import { Injectable } from '@nestjs/common';
import {
  BrowserCapturePayloadDto,
  BrowserCaptureResultDto,
  CapturedListingItemDto,
  PartCategory,
  PartCondition,
  PartLookupDto,
  RecentCaptureItemDto,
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

    if (isRuMarket) {
      await this.prisma.ruMarketSnapshot.create({
        data: {
          partId: existingPart.id,
          source: payload.source,
          condition: cleaned.dominantCondition,
          medianPriceRub: cleaned.medianPrice,
          minPriceRub: cleaned.minPrice,
          listingsInStock: cleaned.listingsInStock,
          listingsOnOrder: cleaned.listingsOnOrder,
          avgViewsPerDay: cleaned.avgViewsPerDay ?? 15,
          avgDaysToSell: 14,
          wordstatMonthly: 350,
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
      message: `Сохранено в PostgreSQL для ${vehicleLabel} (${existingPart.oemNumber}) как manual_verified!`,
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
}
