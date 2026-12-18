import { Injectable } from '@nestjs/common';
import {
  CnQuoteDto,
  Item1688DetailDto,
  Item1688SkuDto,
  PartCondition,
  PartDto,
  Select1688SkuPayloadDto,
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

const MIN_VALID_CNY_BY_CATEGORY: Record<string, number> = {
  optics: 250, // Complete LED headlight/DRL assembly is never ¥13-60
  suspension: 150, // Air strut / compressor
  mirrors: 120, // Complete side mirror assembly
  body: 150, // Bumper / hood / fender
  electronics: 50, // Modules / door handles / locks
  sensors: 45, // Cameras / radars / TPMS
  cooling: 100,
  consumables: 10,
};

const AUTO_PART_NOUNS_CN = [
  '大灯',
  '尾灯',
  '日行灯',
  '雾灯',
  '车灯',
  '总成',
  '雷达',
  '摄像头',
  '传感器',
  '门把手',
  '后视镜',
  '倒车镜',
  '减震',
  '滑柱',
  '空气悬架',
  '打气泵',
  '保险杠',
  '中网',
  '模块',
  '配件',
];

const BRAND_GROUPS_FOR_MATCH: string[][] = [
  ['理想', 'LIXIANG'],
  ['吉利', '星越', '缤越', '博越', 'GEELY', 'MONJARO', 'COOLRAY', 'ATLAS'],
  ['极氪', 'ZEEKR'],
  ['捷途', '旅行者', '大圣', 'JETOUR'],
  ['奇瑞', '瑞虎', 'CHERY', 'TIGGO'],
  ['哈弗', '初恋', '大狗', 'HAVAL', 'JOLION', 'DARGO'],
  ['长安', 'CHANGAN', 'UNI-K', 'UNI-V'],
  ['坦克', 'TANK'],
  ['岚图', 'VOYAH'],
  ['比亚迪', 'BYD'],
  ['欧萌达', 'OMODA'],
  ['星途', 'EXEED'],
  ['传祺', 'GAC'],
  ['红旗', 'HONGQI'],
];

const PAIR_OR_SET_KEYWORDS_CN = ['一对', '一套', '左右一对', '2只装', '两只装', '全套'];

function extractExpectedBrandTokens(part: PartDto): string[] {
  const combined = `${part.nameCn} ${part.nameRu}`.toUpperCase();
  const matched: string[] = [];
  for (const group of BRAND_GROUPS_FOR_MATCH) {
    if (group.some((token) => combined.includes(token.toUpperCase()))) {
      for (const t of group) {
        if (!matched.includes(t)) matched.push(t);
      }
    }
  }
  return matched;
}

function calcMedian(sortedAsc: number[]): number {
  if (sortedAsc.length === 0) return 0;
  const mid = Math.floor(sortedAsc.length / 2);
  return sortedAsc.length % 2 === 1
    ? sortedAsc[mid]
    : (sortedAsc[mid - 1] + sortedAsc[mid]) / 2;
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

    const minPriceFloor = MIN_VALID_CNY_BY_CATEGORY[part.category] ?? 30;
    const oemUpper = part.oemNumber.trim().toUpperCase();
    const oemCompact = oemUpper.replace(/[^A-Z0-9]/g, '');
    const expectedBrands = extractExpectedBrandTokens(part);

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
        continue; // Drop lens/bracket/shell/deposit traps automatically
      }
      // Skip 2-piece pair/set listings ("一对" / "一套") for single-unit categories like optics/mirrors
      if (
        (part.category === 'optics' || part.category === 'mirrors') &&
        PAIR_OR_SET_KEYWORDS_CN.some((kw) => title.includes(kw))
      ) {
        continue;
      }

      // Strict relevance gate: prevents AI smart glasses ("摄像头") or Mercedes GLE cameras matching Geely/Lixiang!
      const titleUpper = title.toUpperCase();
      const titleCompact = titleUpper.replace(/[^A-Z0-9]/g, '');
      const hasOemMatch =
        Boolean(oemUpper) &&
        (titleUpper.includes(oemUpper) ||
          (oemCompact.length >= 7 && titleCompact.includes(oemCompact)));
      const hasBrandMatch =
        expectedBrands.length > 0 &&
        expectedBrands.some((b) => titleUpper.includes(b.toUpperCase()));
      const hasPartNoun = AUTO_PART_NOUNS_CN.some((kw) => title.includes(kw));

      const isRelevant =
        hasOemMatch ||
        (hasBrandMatch && hasPartNoun) ||
        (expectedBrands.length === 0 && hasPartNoun);
      if (!isRelevant) {
        continue;
      }

      const rawPrice =
        item.price ??
        item.price_info?.sale_price ??
        item.price_info?.price ??
        item.quantity_prices?.[0]?.price;
      const priceCny = Number(rawPrice);
      if (!Number.isFinite(priceCny) || priceCny < minPriceFloor) {
        continue; // Drop ¥2.5 / ¥13.5 / ¥40 non-assembly junk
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

    // Group by condition and emit ONE clean representative MEDIAN quote per condition
    // (avoids AnalyticsService picking the cheapest outlier ¥551 when real price is ¥2500!)
    const byCondition = new Map<PartCondition, typeof parsedCandidates>();
    for (const c of parsedCandidates) {
      const list = byCondition.get(c.condition) ?? [];
      list.push(c);
      byCondition.set(c.condition, list);
    }

    const nowIso = new Date().toISOString();
    const results: Omit<CnQuoteDto, 'id'>[] = [];

    for (const [cond, list] of byCondition.entries()) {
      const sorted = [...list].sort((a, b) => a.priceCny - b.priceCny);
      const rawMed = calcMedian(sorted.map((x) => x.priceCny));
      const trimmed =
        sorted.length >= 3
          ? sorted.filter(
              (x) => x.priceCny >= rawMed * 0.4 && x.priceCny <= rawMed * 2.8,
            )
          : sorted;
      const pool = trimmed.length > 0 ? trimmed : sorted;
      const medPrice = Math.round(calcMedian(pool.map((x) => x.priceCny)) * 100) / 100;
      // Pick the listing closest to the median price so the 1688 URL matches the representative price
      const representative = pool.reduce((best, cur) =>
        Math.abs(cur.priceCny - medPrice) < Math.abs(best.priceCny - medPrice)
          ? cur
          : best,
      );

      results.push({
        partId: part.id,
        source: '1688',
        condition: cond,
        capturedAt: nowIso,
        unitPriceCny: medPrice,
        domesticShippingCny: 25,
        moq: representative.moq,
        sellerRating: 4.8,
        isCompleteAssembly: true,
        url: representative.url,
        dataQuality: 'api_live',
      });
    }

    return results;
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

  extract1688ItemId(urlOrId: string): string | null {
    const raw = (urlOrId ?? '').trim();
    if (/^\d{8,16}$/.test(raw)) return raw;
    const m = raw.match(/offer\/(\d{8,16})|item_id=(\d{8,16})/i);
    return m?.[1] ?? m?.[2] ?? null;
  }

  /**
   * Fetch all SKU variants inside a specific 1688 product page via TMAPI
   * `/1688/item_detail` (with fallback to `/1688/v2/item_detail`) so the user
   * can distinguish empty shells ("空壳" ¥800) from complete OEM assemblies (¥3200).
   */
  async fetchItemDetail(
    urlOrId: string,
    fetchImpl: typeof fetch = fetch,
  ): Promise<Item1688DetailDto> {
    const itemId = this.extract1688ItemId(urlOrId);
    const productUrl = itemId
      ? `https://detail.1688.com/offer/${itemId}.html`
      : urlOrId;

    if (!itemId) {
      return {
        itemId: '',
        title: '',
        shopName: '',
        productUrl,
        mainImage: '',
        minPriceCny: 0,
        maxPriceCny: 0,
        skus: [],
        error: 'Не удалось извлечь ID товара 1688 из ссылки.',
      };
    }

    const token = process.env.TMAPI_API_TOKEN?.trim();
    if (!token) {
      return {
        itemId,
        title: '',
        shopName: '',
        productUrl,
        mainImage: '',
        minPriceCny: 0,
        maxPriceCny: 0,
        skus: [],
        error: 'TMAPI_API_TOKEN не задан в .env.',
      };
    }

    const paths = ['/1688/item_detail', '/1688/v2/item_detail', '/1688/global/item_detail'];
    let data: Record<string, unknown> | null = null;
    let lastErr = '';

    for (const path of paths) {
      const url = new URL(`${this.getBaseUrl()}${path}`);
      url.searchParams.set('apiToken', token);
      url.searchParams.set('item_id', itemId);

      const res = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json', apikey: token },
      });

      let json: Record<string, unknown> | null = null;
      let rawText = '';
      try {
        rawText = await res.text();
        json = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        // non-json
      }

      if (!res.ok) {
        lastErr = `TMAPI HTTP ${res.status}: ${String(json?.msg ?? json?.message ?? rawText.slice(0, 120))}`;
        if (res.status === 404) continue;
        break;
      }

      if (json?.code && Number(json.code) !== 200) {
        lastErr = `TMAPI code ${String(json.code)}: ${String(json.msg ?? json.message ?? 'error')}`;
        continue;
      }

      if (json?.data && typeof json.data === 'object') {
        data = json.data as Record<string, unknown>;
        break;
      }
    }

    if (!data) {
      return {
        itemId,
        title: '',
        shopName: '',
        productUrl,
        mainImage: '',
        minPriceCny: 0,
        maxPriceCny: 0,
        skus: [],
        error: lastErr || 'TMAPI не вернул детали товара.',
      };
    }

    const title = String(data.title ?? '');
    const shopObj = (data.shop_info ?? {}) as Record<string, unknown>;
    const shopName = String(shopObj.company_name ?? shopObj.shop_name ?? '');
    const imgs = (data.main_imgs ?? data.main_images ?? []) as string[];
    const mainImage = Array.isArray(imgs) && imgs.length > 0 ? String(imgs[0]) : '';

    const rawSkus: Array<{
      skuId: string;
      specText: string;
      priceCny: number;
      stock: number | null;
      imageUrl: string;
    }> = [];

    // Format A: data.skus = { sku_items: [...] } or array
    const skusNode = data.skus as Record<string, unknown> | unknown[] | undefined;
    const skuArray: unknown[] = Array.isArray(skusNode)
      ? skusNode
      : Array.isArray((skusNode as Record<string, unknown> | undefined)?.sku_items)
        ? ((skusNode as Record<string, unknown>).sku_items as unknown[])
        : [];

    for (const entry of skuArray) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const price = Number(obj.sale_price ?? obj.price ?? obj.origin_price);
      if (!Number.isFinite(price) || price <= 0) continue;
      const specText = String(
        obj.spec_text ?? obj.props_names ?? obj.spec_attrs ?? obj.sku_name ?? 'Вариант',
      );
      const stockVal = Number(obj.stock ?? obj.can_book_count);
      rawSkus.push({
        skuId: String(obj.sku_id ?? obj.spec_id ?? rawSkus.length + 1),
        specText,
        priceCny: Math.round(price * 100) / 100,
        stock: Number.isFinite(stockVal) ? stockVal : null,
        imageUrl: String(obj.sku_image ?? obj.img_url ?? ''),
      });
    }

    // Format B: data.sku_info.sku_map = { "spec name": { price, stock, sku_id } }
    const skuInfo = data.sku_info as Record<string, unknown> | undefined;
    const skuMap = (skuInfo?.sku_map ?? data.sku_map) as
      | Record<string, Record<string, unknown>>
      | undefined;
    if (rawSkus.length === 0 && skuMap && typeof skuMap === 'object') {
      for (const [specKey, val] of Object.entries(skuMap)) {
        if (!val || typeof val !== 'object') continue;
        const price = Number(val.sale_price ?? val.price ?? val.discount_price);
        if (!Number.isFinite(price) || price <= 0) continue;
        const stockVal = Number(val.stock ?? val.can_book_count);
        rawSkus.push({
          skuId: String(val.sku_id ?? val.spec_id ?? rawSkus.length + 1),
          specText: specKey,
          priceCny: Math.round(price * 100) / 100,
          stock: Number.isFinite(stockVal) ? stockVal : null,
          imageUrl: String(val.img_url ?? val.sku_image ?? ''),
        });
      }
    }

    // Fallback Format C: wholesale price tiers (no separate SKU variations)
    if (rawSkus.length === 0) {
      const priceInfo = (data.price_info ?? data.tiered_price_info ?? {}) as Record<
        string,
        unknown
      >;
      const tiers = (priceInfo.sku_prices ?? priceInfo.prices ?? []) as Array<
        Record<string, unknown>
      >;
      if (Array.isArray(tiers)) {
        for (const t of tiers) {
          const price = Number(t.price ?? t.sale_price);
          if (!Number.isFinite(price) || price <= 0) continue;
          rawSkus.push({
            skuId: `tier-${rawSkus.length + 1}`,
            specText: `Опт от ${String(t.begin_amount ?? t.startQuantity ?? 1)} шт.`,
            priceCny: Math.round(price * 100) / 100,
            stock: null,
            imageUrl: mainImage,
          });
        }
      }
    }

    const enrichedSkus: Item1688SkuDto[] = rawSkus
      .map((s) => {
        const combined = `${title} ${s.specText}`;
        const cond = this.parser.detectCondition(combined);
        const trap = this.parser.checkCompleteAssembly(s.specText);
        return {
          ...s,
          detectedCondition: cond,
          isLikelyTrap: !trap.isCompleteAssembly,
          trapReason: trap.trapReason,
        };
      })
      .sort((a, b) => a.priceCny - b.priceCny);

    const prices = enrichedSkus.map((s) => s.priceCny);
    const minPriceCny = prices.length > 0 ? prices[0] : 0;
    const maxPriceCny = prices.length > 0 ? prices[prices.length - 1] : 0;

    return {
      itemId,
      title,
      shopName,
      productUrl,
      mainImage,
      minPriceCny,
      maxPriceCny,
      skus: enrichedSkus,
    };
  }

  async saveSelectedSkuQuote(
    partId: number,
    payload: Select1688SkuPayloadDto,
  ): Promise<{ saved: boolean; quoteId: number }> {
    const created = await this.prisma.cnMarketQuote.create({
      data: {
        partId,
        source: '1688',
        condition: payload.condition,
        unitPriceCny: payload.unitPriceCny,
        domesticShippingCny: 25,
        moq: 1,
        sellerRating: 4.9,
        isCompleteAssembly: true,
        url: payload.url,
        dataQuality: 'manual_verified',
      },
    });
    return { saved: true, quoteId: created.id };
  }
}
