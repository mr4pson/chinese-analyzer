import { Injectable } from '@nestjs/common';
import {
  ClearDemoResultDto,
  DiscoverAvitoPayloadDto,
  DiscoverAvitoResultDto,
  DiscoveredPartSummaryDto,
  PartCategory,
  PartCondition,
  PartDto,
} from '@chinese-analyzer/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  estimateTurnoverFromDiff,
  extractListingId,
} from './browser-capture.service';
import { OemTextParserService } from './oem-text-parser.service';
import { Tmapi1688CollectorService } from './tmapi-1688-collector.service';

interface GroupedOemBucket {
  oem: string;
  condition: PartCondition;
  titles: string[];
  prices: number[];
  inStock: number;
  onOrder: number;
  listingIds: string[];
  sampleUrl: string;
}

function median(sortedAsc: number[]): number {
  if (sortedAsc.length === 0) return 0;
  const mid = Math.floor(sortedAsc.length / 2);
  return sortedAsc.length % 2 === 1
    ? sortedAsc[mid]
    : (sortedAsc[mid - 1] + sortedAsc[mid]) / 2;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

@Injectable()
export class DiscoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parser: OemTextParserService,
    private readonly tmapi1688: Tmapi1688CollectorService,
  ) {}

  /**
   * Pure grouping step: takes raw Avito search cards (e.g. "Geely Monjaro фара"),
   * removes storefront SEO spam & accessory traps, extracts real OEMs,
   * and returns deduplicated buckets ready for PostgreSQL + TMAPI 1688 sync.
   */
  extractDiscoveryBuckets(payload: DiscoverAvitoPayloadDto): {
    buckets: GroupedOemBucket[];
    spamFiltered: number;
    trapsFiltered: number;
    noOemSkipped: number;
  } {
    let spamFiltered = 0;
    let trapsFiltered = 0;
    let noOemSkipped = 0;

    const bucketMap = new Map<string, GroupedOemBucket>();

    for (const item of payload.items ?? []) {
      const title = (item.title ?? '').trim();
      const snippet = (item.snippet ?? '').trim();
      if (!title || !Number.isFinite(item.price) || item.price < 200) {
        continue;
      }

      const spam = this.parser.isStorefrontSpam(title, snippet);
      if (spam.isSpam) {
        spamFiltered += 1;
        continue;
      }

      const trap = this.parser.checkCompleteAssembly(`${title} ${snippet}`);
      if (!trap.isCompleteAssembly) {
        trapsFiltered += 1;
        continue;
      }

      // Extract OEM from title FIRST so adjacent snippet numbers never shadow the real OEM
      const titleOems = this.parser.extractOems(title);
      const oems =
        titleOems.length > 0 ? titleOems : this.parser.extractOems(snippet);
      if (oems.length === 0) {
        noOemSkipped += 1;
        continue;
      }

      const oem = oems[0];
      // Respect explicit Avito card condition badge ("Б/у" / "Новое") first, fallback to text detection
      const detectedFromText = this.parser.detectCondition(`${title} ${snippet}`);
      const condition: PartCondition =
        item.condition === 'used' || detectedFromText === 'used'
          ? 'used'
          : (item.condition ?? detectedFromText);
      const key = `${oem}::${condition}`;

      let bucket = bucketMap.get(key);
      if (!bucket) {
        bucket = {
          oem,
          condition,
          titles: [],
          prices: [],
          inStock: 0,
          onOrder: 0,
          listingIds: [],
          sampleUrl: item.url ?? payload.pageUrl,
        };
        bucketMap.set(key, bucket);
      }

      bucket.titles.push(title);
      bucket.prices.push(item.price);
      const listingId = extractListingId(item.externalId, item.url);
      if (listingId && !bucket.listingIds.includes(listingId)) {
        bucket.listingIds.push(listingId);
      }
      if (item.inStock === false) {
        bucket.onOrder += 1;
      } else {
        bucket.inStock += 1;
      }
    }

    const buckets = Array.from(bucketMap.values()).sort(
      (a, b) => b.prices.length - a.prices.length,
    );

    return { buckets, spamFiltered, trapsFiltered, noOemSkipped };
  }

  async discoverFromAvito(
    payload: DiscoverAvitoPayloadDto,
  ): Promise<DiscoverAvitoResultDto> {
    const brand = payload.brand.trim();
    const model = payload.model.trim();
    const { buckets, spamFiltered, trapsFiltered, noOemSkipped } =
      this.extractDiscoveryBuckets(payload);

    if (buckets.length === 0) {
      return {
        itemsReceived: payload.items?.length ?? 0,
        spamFiltered,
        trapsFiltered,
        noOemSkipped,
        uniqueOemsFound: 0,
        partsSaved: 0,
        cnQuotesSaved: 0,
        syncErrors: [],
        parts: [],
        message: `Не найдено новых реальных OEM на странице (отсечено заглушек: ${spamFiltered}, ловушек: ${trapsFiltered}, без OEM в тексте: ${noOemSkipped}). Попробуйте добавить слово "оригинал" в поиск Авито.`,
      };
    }

    const cnHint = this.parser.buildChineseQuery(brand, model, payload.query);
    const vehicle = await this.prisma.vehicle.upsert({
      where: { brand_model: { brand, model } },
      update: {},
      create: {
        brand,
        model,
        cnName: cnHint.cnModelName,
        segment: ['lixiang', 'zeekr', 'voyah', 'tank', 'avatr', 'hongqi'].includes(
          brand.toLowerCase(),
        )
          ? 'premium'
          : 'mass',
        fleetSizeRf: 25_000,
        avgAgeYears: 2.0,
      },
    });

    const shouldSync1688 =
      payload.autoSync1688 !== false && this.tmapi1688.isConfigured();

    const parts: DiscoveredPartSummaryDto[] = [];
    const syncErrors: string[] = [];
    let partsSaved = 0;
    let cnQuotesSaved = 0;

    // Cap to 15 unique OEMs per discovery click so API sync stays fast & credit-friendly
    const limitedBuckets = buckets.slice(0, 15);

    for (const bucket of limitedBuckets) {
      const sorted = [...bucket.prices].sort((a, b) => a - b);
      const rawMed = median(sorted);
      const cleanPrices =
        sorted.length >= 3
          ? sorted.filter((p) => p >= rawMed * 0.3 && p <= rawMed * 3.5)
          : sorted;
      const finalPrices = cleanPrices.length > 0 ? cleanPrices : sorted;
      const medianRub = round2(median(finalPrices));
      const minRub = round2(finalPrices[0]);

      const bestTitle = bucket.titles[0].slice(0, 95);
      const titleMeta = this.parser.inferPartMeta(bestTitle);
      const meta =
        titleMeta.cnPartTerm !== '原厂配件'
          ? titleMeta
          : this.parser.inferPartMeta(payload.query);
      const cnInfo = this.parser.buildChineseQuery(brand, model, bestTitle);
      const category: PartCategory = payload.category ?? meta.category;

      const savedPart = await this.prisma.part.upsert({
        where: {
          vehicleId_oemNumber: {
            vehicleId: vehicle.id,
            oemNumber: bucket.oem,
          },
        },
        update: {
          nameRu: bestTitle,
          nameCn: cnInfo.cnPartQuery,
          category,
          weightKg: meta.weightKg,
          lengthCm: meta.lengthCm,
          widthCm: meta.widthCm,
          heightCm: meta.heightCm,
          isFragile: meta.isFragile,
        },
        create: {
          vehicleId: vehicle.id,
          oemNumber: bucket.oem,
          nameRu: bestTitle,
          nameCn: cnInfo.cnPartQuery,
          category,
          weightKg: meta.weightKg,
          lengthCm: meta.lengthCm,
          widthCm: meta.widthCm,
          heightCm: meta.heightCm,
          isFragile: meta.isFragile,
          b2bStoDemand: 'high',
          notes: `Реальный OEM найден через Avito Discovery (${payload.query})`,
        },
      });

      const prevSnaps = await this.prisma.ruMarketSnapshot.findMany({
        where: { partId: savedPart.id, condition: bucket.condition },
        orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
        take: 10,
      });
      const latestPrev = prevSnaps[0];
      const oneDayAgoMs = Date.now() - 86_400_000;
      const baselineForDiff = prevSnaps.find(
        (s) =>
          s.source === 'avito' &&
          s.listingIds.length >= 2 &&
          s.capturedAt.getTime() <= oneDayAgoMs,
      );
      const turnoverDiff =
        baselineForDiff && bucket.listingIds.length > 0
          ? estimateTurnoverFromDiff(
              baselineForDiff.listingIds,
              baselineForDiff.capturedAt,
              bucket.listingIds,
            )
          : null;
      const preservedVerified = Boolean(latestPrev?.demandVerified);

      await this.prisma.ruMarketSnapshot.create({
        data: {
          partId: savedPart.id,
          source: 'avito',
          condition: bucket.condition,
          medianPriceRub: medianRub,
          minPriceRub: minRub,
          listingsInStock: bucket.inStock,
          listingsOnOrder: bucket.onOrder,
          avgViewsPerDay: preservedVerified ? latestPrev.avgViewsPerDay : 16,
          avgDaysToSell:
            turnoverDiff?.estimatedDaysToSell ??
            (preservedVerified ? latestPrev.avgDaysToSell : 14),
          wordstatMonthly: preservedVerified ? latestPrev.wordstatMonthly : 350,
          listingIds: bucket.listingIds.slice(0, 60),
          demandVerified: Boolean(preservedVerified || turnoverDiff !== null),
          dataQuality: 'manual_verified',
        },
      });
      partsSaved += 1;

      let cnPriceCny: number | null = null;
      let cnUrl = '';
      let savedForThisPart = 0;

      if (shouldSync1688) {
        try {
          const partDto: PartDto = {
            id: savedPart.id,
            vehicleId: savedPart.vehicleId,
            oemNumber: savedPart.oemNumber,
            nameRu: savedPart.nameRu,
            nameCn: savedPart.nameCn,
            category: savedPart.category,
            weightKg: savedPart.weightKg,
            lengthCm: savedPart.lengthCm,
            widthCm: savedPart.widthCm,
            heightCm: savedPart.heightCm,
            isFragile: savedPart.isFragile,
            b2bStoDemand: savedPart.b2bStoDemand,
            crossNumbers: savedPart.crossNumbers,
            notes: savedPart.notes,
          };
          const quotes = await this.tmapi1688.fetchQuotes(partDto);
          for (const q of quotes) {
            await this.prisma.cnMarketQuote.create({
              data: {
                partId: q.partId,
                source: q.source,
                condition: q.condition,
                unitPriceCny: q.unitPriceCny,
                domesticShippingCny: q.domesticShippingCny,
                moq: q.moq,
                sellerRating: q.sellerRating,
                isCompleteAssembly: q.isCompleteAssembly,
                url: q.url,
                dataQuality: 'api_live',
              },
            });
            savedForThisPart += 1;
            cnQuotesSaved += 1;
          }
          if (quotes.length > 0) {
            cnPriceCny = quotes[0].unitPriceCny;
            cnUrl = quotes[0].url;
          }
        } catch (err) {
          syncErrors.push(
            `${bucket.oem}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      parts.push({
        oemNumber: bucket.oem,
        nameRu: bestTitle,
        ruMedianPriceRub: medianRub,
        listingsCount: finalPrices.length,
        cnPriceCny,
        cnQuotesSaved: savedForThisPart,
        cnUrl,
      });
    }

    return {
      itemsReceived: payload.items.length,
      spamFiltered,
      trapsFiltered,
      noOemSkipped,
      uniqueOemsFound: buckets.length,
      partsSaved,
      cnQuotesSaved,
      syncErrors,
      parts,
      message: `Найдено и сохранено ${partsSaved} реальных OEM для ${brand} ${model}! Подтянуто цен с 1688: ${cnQuotesSaved}. Отсечено заглушек: ${spamFiltered}.`,
    };
  }

  async clearDemoSeed(): Promise<ClearDemoResultDto> {
    const [ruRes, cnRes] = await this.prisma.$transaction([
      this.prisma.ruMarketSnapshot.deleteMany({
        where: { dataQuality: 'demo_seed' },
      }),
      this.prisma.cnMarketQuote.deleteMany({
        where: { dataQuality: 'demo_seed' },
      }),
    ]);

    const orphanParts = await this.prisma.part.deleteMany({
      where: {
        ruSnapshots: { none: {} },
        cnQuotes: { none: {} },
      },
    });

    return {
      ruDeleted: ruRes.count,
      cnDeleted: cnRes.count,
      orphanPartsDeleted: orphanParts.count,
    };
  }
}
