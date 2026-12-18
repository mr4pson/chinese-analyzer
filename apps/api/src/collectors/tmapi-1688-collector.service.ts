import { Injectable } from '@nestjs/common';
import {
  CnQuoteDto,
  PartCondition,
  PartDto,
  SyncRunResultDto,
} from '@chinese-analyzer/shared';
import { PrismaService } from '../prisma/prisma.service';
import { CnMarketCollector } from './collector.interfaces';
import { OemTextParserService } from './oem-text-parser.service';

interface TmapiSearchItem {
  title?: string;
  price?: number | string;
  price_info?: {
    price?: number | string;
    sale_price?: number | string;
    origin_price?: number | string;
  };
  quantity_prices?: Array<{
    startQuantity?: number | string;
    price?: number | string;
  }>;
  moq?: number | string;
  detail_url?: string;
  product_url?: string;
  shop_info?: { shop_repurchase_rate?: string; score?: number | string };
}

interface TmapiSearchResponse {
  code?: number;
  msg?: string;
  message?: string;
  data?: {
    items?: TmapiSearchItem[];
  };
}

@Injectable()
export class Tmapi1688CollectorService implements CnMarketCollector {
  readonly sourceName = '1688';

  constructor(
    private readonly prisma: PrismaService,
    private readonly parser: OemTextParserService,
  ) {}

  isConfigured(): boolean {
    return Boolean(process.env.TMAPI_API_TOKEN?.trim());
  }

  private getBaseUrl(): string {
    const raw = (
      process.env.TMAPI_BASE_URL?.trim() || 'https://api.tmapi.top'
    ).replace(/\/$/, '');
    // Upgrade default http://api.tmapi.top -> https://api.tmapi.top so redirects never drop auth headers
    return raw.replace(/^http:\/\/api\.tmapi\.top$/i, 'https://api.tmapi.top');
  }

  private async queryEndpoint(
    path: string,
    keyword: string,
    token: string,
    fetchImpl: typeof fetch,
    extraParams: Record<string, string> = {},
  ): Promise<{ ok: boolean; status: number; items: TmapiSearchItem[]; errorText?: string }> {
    const url = new URL(`${this.getBaseUrl()}${path}`);
    url.searchParams.set('apiToken', token);
    url.searchParams.set('keyword', keyword);
    url.searchParams.set('page', '1');
    url.searchParams.set('page_size', '15');
    for (const [k, v] of Object.entries(extraParams)) {
      url.searchParams.set(k, v);
    }

    const res = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        apikey: token,
      },
    });

    let payload: TmapiSearchResponse | null = null;
    let rawText = '';
    try {
      rawText = await res.text();
      payload = JSON.parse(rawText) as TmapiSearchResponse;
    } catch {
      // Non-JSON response body
    }

    if (!res.ok) {
      const detail =
        payload?.msg ||
        payload?.message ||
        rawText.slice(0, 140) ||
        res.statusText;
      return {
        ok: false,
        status: res.status,
        items: [],
        errorText: `TMAPI HTTP ${res.status}: ${detail}`,
      };
    }

    if (payload?.code && payload.code !== 200) {
      return {
        ok: false,
        status: payload.code,
        items: [],
        errorText: `TMAPI code ${payload.code}: ${payload.msg ?? payload.message ?? 'unknown'}`,
      };
    }

    return {
      ok: true,
      status: 200,
      items: payload?.data?.items ?? [],
    };
  }

  /**
   * Search 1688 via TMAPI gateway by OEM number (primary) or CN name (fallback),
   * filter accessory traps & extreme fake-price outliers, and map to CnQuoteDto.
   */
  async fetchQuotes(
    part: PartDto,
    fetchImpl: typeof fetch = fetch,
  ): Promise<Omit<CnQuoteDto, 'id'>[]> {
    const token = process.env.TMAPI_API_TOKEN?.trim();
    if (!token) return [];

    const queries = [part.oemNumber, part.nameCn].filter(
      (q): q is string => Boolean(q && q.trim()),
    );

    let rawItems: TmapiSearchItem[] = [];
    let lastError: string | undefined;

    for (const kw of queries) {
      // Try primary /1688/search/items first, fall back to /1688/global/search/items if 404
      let resp = await this.queryEndpoint('/1688/search/items', kw, token, fetchImpl);
      if (!resp.ok && resp.status === 404) {
        resp = await this.queryEndpoint(
          '/1688/global/search/items',
          kw,
          token,
          fetchImpl,
          { language: 'zh' },
        );
      }
      if (!resp.ok) {
        lastError = resp.errorText;
        // Stop immediately on auth/credit errors (401/403) instead of burning retries
        if (resp.status === 401 || resp.status === 403) {
          throw new Error(resp.errorText);
        }
        continue;
      }
      if (resp.items.length > 0) {
        rawItems = resp.items;
        break;
      }
    }

    if (rawItems.length === 0) {
      if (lastError) {
        throw new Error(lastError);
      }
      return [];
    }

    const parsedCandidates: Array<{
      priceCny: number;
      moq: number;
      condition: PartCondition;
      url: string;
    }> = [];

    for (const item of rawItems) {
      const title = item.title ?? '';
      const signals = this.parser.parse(title);
      if (!signals.isCompleteAssembly) {
        continue; // Drop lens/bracket/deposit traps automatically
      }
      const rawPrice =
        item.price ??
        item.price_info?.sale_price ??
        item.price_info?.price ??
        item.quantity_prices?.[0]?.price;
      const priceCny = Number(rawPrice);
      if (!Number.isFinite(priceCny) || priceCny <= 1) {
        continue;
      }
      const rawMoq = item.moq ?? item.quantity_prices?.[0]?.startQuantity ?? 1;
      const moq = Math.max(1, Math.round(Number(rawMoq) || 1));
      parsedCandidates.push({
        priceCny,
        moq,
        condition: signals.detectedCondition,
        url: item.product_url ?? item.detail_url ?? '',
      });
    }

    if (parsedCandidates.length === 0) return [];

    // Filter extreme fake-low bait prices (< 30% of median) when >= 3 listings exist
    const sortedPrices = parsedCandidates
      .map((c) => c.priceCny)
      .sort((a, b) => a - b);
    const medianPrice = sortedPrices[Math.floor(sortedPrices.length / 2)];
    const cleaned =
      parsedCandidates.length >= 3
        ? parsedCandidates.filter((c) => c.priceCny >= medianPrice * 0.3)
        : parsedCandidates;

    const nowIso = new Date().toISOString();
    return cleaned.slice(0, 3).map((c) => ({
      partId: part.id,
      source: '1688',
      condition: c.condition,
      capturedAt: nowIso,
      unitPriceCny: c.priceCny,
      domesticShippingCny: 18,
      moq: c.moq,
      sellerRating: 4.8,
      isCompleteAssembly: true,
      url: c.url,
      dataQuality: 'api_live',
    }));
  }

  async syncCatalog(limit = 10): Promise<SyncRunResultDto> {
    const startedAt = new Date().toISOString();
    if (!this.isConfigured()) {
      return {
        provider: 'tmapi_1688',
        configured: false,
        partsScanned: 0,
        quotesSaved: 0,
        trapsFiltered: 0,
        errors: [
          'TMAPI_API_TOKEN не задан в .env. Добавьте токен шлюза 1688 (tmapi.top) для живой синхронизации, либо используйте CSV-импорт / ручной ввод.',
        ],
        startedAt,
        finishedAt: new Date().toISOString(),
      };
    }

    const parts = await this.prisma.part.findMany({
      take: limit,
      orderBy: { id: 'asc' },
    });

    let quotesSaved = 0;
    const errors: string[] = [];

    for (const row of parts) {
      try {
        const partDto: PartDto = {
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
        const quotes = await this.fetchQuotes(partDto);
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
          quotesSaved += 1;
        }
      } catch (err) {
        errors.push(
          `${row.oemNumber}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return {
      provider: 'tmapi_1688',
      configured: true,
      partsScanned: parts.length,
      quotesSaved,
      trapsFiltered: 0,
      errors,
      startedAt,
      finishedAt: new Date().toISOString(),
    };
  }

  async syncSinglePart(partId: number): Promise<SyncRunResultDto> {
    const startedAt = new Date().toISOString();
    if (!this.isConfigured()) {
      return {
        provider: 'tmapi_1688',
        configured: false,
        partsScanned: 0,
        quotesSaved: 0,
        trapsFiltered: 0,
        errors: ['TMAPI_API_TOKEN не задан в .env'],
        startedAt,
        finishedAt: new Date().toISOString(),
      };
    }

    const row = await this.prisma.part.findUnique({ where: { id: partId } });
    if (!row) {
      return {
        provider: 'tmapi_1688',
        configured: true,
        partsScanned: 0,
        quotesSaved: 0,
        trapsFiltered: 0,
        errors: [`Деталь #${partId} не найдена`],
        startedAt,
        finishedAt: new Date().toISOString(),
      };
    }

    let quotesSaved = 0;
    const errors: string[] = [];
    try {
      const quotes = await this.fetchQuotes({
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
      });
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
        quotesSaved += 1;
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }

    return {
      provider: 'tmapi_1688',
      configured: true,
      partsScanned: 1,
      quotesSaved,
      trapsFiltered: 0,
      errors,
      startedAt,
      finishedAt: new Date().toISOString(),
    };
  }
}
