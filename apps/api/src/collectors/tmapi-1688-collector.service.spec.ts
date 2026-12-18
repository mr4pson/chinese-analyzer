import { afterEach, describe, expect, it } from 'vitest';
import { PartDto } from '@chinese-analyzer/shared';
import { OemTextParserService } from './oem-text-parser.service';
import { Tmapi1688CollectorService } from './tmapi-1688-collector.service';

describe('Tmapi1688CollectorService', () => {
  const originalToken = process.env.TMAPI_API_TOKEN;

  afterEach(() => {
    if (originalToken === undefined) {
      delete process.env.TMAPI_API_TOKEN;
    } else {
      process.env.TMAPI_API_TOKEN = originalToken;
    }
  });

  it('sends apikey header, filters traps/irrelevant junk, and emits median quote per condition', async () => {
    process.env.TMAPI_API_TOKEN = 'test-token';
    const collector = new Tmapi1688CollectorService(
      {} as never,
      new OemTextParserService(),
    );

    const part: PartDto = {
      id: 42,
      vehicleId: 1,
      oemNumber: '8891807780',
      nameRu: 'Камера 360',
      nameCn: '吉利星越L 前摄像头',
      category: 'sensors',
      weightKg: 0.28,
      lengthCm: 12,
      widthCm: 10,
      heightCm: 8,
      isFragile: true,
      b2bStoDemand: 'high',
      crossNumbers: [],
      notes: '',
    };

    let capturedApiKeyHeader = '';
    const mockFetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedApiKeyHeader = headers['apikey'] ?? '';
      const payload = {
        code: 200,
        data: {
          items: [
            { title: '吉利星越L 摄像头支架 8891807780', price: 25, moq: 1 }, // trap bracket
            { title: '塑料收纳盒 12345', price: 15, moq: 1 }, // non-automotive junk
            { title: '吉利星越L 前摄像头 8891807780 原厂', price: 15, moq: 1 }, // below sensor price floor (45)
            { title: '吉利星越L 前摄像头 8891807780 原厂全新', price_info: { sale_price: '380' }, moq: 1, product_url: 'https://detail.1688.com/1' },
            { title: '吉利星越L 360前摄像头 8891807780 原厂', price: 410, moq: 2, detail_url: 'https://detail.1688.com/2' },
            { title: '吉利星越L 360前摄像头 8891807780 原厂', price: 440, moq: 1, product_url: 'https://detail.1688.com/4' },
            { title: '吉利星越L 前摄像头 8891807780 拆车件', quantity_prices: [{ startQuantity: 1, price: '260' }], product_url: 'https://detail.1688.com/3' },
          ],
        },
      };
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () => JSON.stringify(payload),
      } as unknown as Response;
    };

    const quotes = await collector.fetchQuotes(part, mockFetch as typeof fetch);
    expect(capturedApiKeyHeader).toBe('test-token');
    expect(quotes).toHaveLength(2); // 1 median oem_new + 1 median used

    const newQuote = quotes.find((q) => q.condition === 'oem_new');
    const usedQuote = quotes.find((q) => q.condition === 'used');
    expect(newQuote?.unitPriceCny).toBe(410);
    expect(newQuote?.dataQuality).toBe('api_live');
    expect(usedQuote?.unitPriceCny).toBe(260);
  });

  it('rejects ¥13.5 / ¥60 headlight junk via optics category price floor (¥250)', async () => {
    process.env.TMAPI_API_TOKEN = 'test-token';
    const collector = new Tmapi1688CollectorService(
      {} as never,
      new OemTextParserService(),
    );

    const headlight: PartDto = {
      id: 47,
      vehicleId: 2,
      oemNumber: 'X01-53011080',
      nameRu: 'Фара правая Lixiang L9',
      nameCn: '理想L9 前大灯总成 原厂',
      category: 'optics',
      weightKg: 4,
      lengthCm: 64,
      widthCm: 32,
      heightCm: 28,
      isFragile: true,
      b2bStoDemand: 'high',
      crossNumbers: [],
      notes: '',
    };

    const mockFetch = async () =>
      ({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({
            code: 200,
            data: {
              items: [
                { title: '新款华强北ai智能眼镜式摄像头记录仪', price: 377 }, // AI glasses junk!
                { title: '0009053902适用于2013-2015奔驰GLE350后视摄像头', price: 320 }, // Wrong brand (Mercedes)!
                { title: '理想L9 大灯插头 X01-53011080', price: 13.5 },
                { title: '理想L9 前大灯 原厂 X01-53011080', price: 59.9 }, // below ¥250 floor
                { title: '理想L9 前大灯总成 原厂 X01-53011080', price: 2800, product_url: 'https://detail.1688.com/real1' },
                { title: '理想L9 前大灯总成 原厂 X01-53011080', price: 3200, product_url: 'https://detail.1688.com/real2' },
              ],
            },
          }),
      }) as unknown as Response;

    const quotes = await collector.fetchQuotes(headlight, mockFetch as typeof fetch);
    expect(quotes).toHaveLength(1);
    expect(quotes[0].unitPriceCny).toBe(3000);
  });

  it('fetches 1688 item detail SKUs and flags empty shells ("空壳") vs complete assemblies', async () => {
    process.env.TMAPI_API_TOKEN = 'test-token';
    const collector = new Tmapi1688CollectorService(
      {} as never,
      new OemTextParserService(),
    );

    const mockFetch = async () =>
      ({
        ok: true,
        status: 200,
        statusText: 'OK',
        text: async () =>
          JSON.stringify({
            code: 200,
            data: {
              item_id: 1057102026347,
              title: '适用理想L9 前大灯总成',
              shop_info: { company_name: '广州汽配工厂' },
              main_images: ['https://example.com/img.jpg'],
              skus: {
                sku_items: [
                  { sku_id: '1', spec_text: '左前空壳不含模块', price: '800', stock: 20 },
                  { sku_id: '2', spec_text: '左前原厂全新总成带模块', price: '3200', stock: 5 },
                ],
              },
            },
          }),
      }) as unknown as Response;

    const detail = await collector.fetchItemDetail(
      'https://detail.1688.com/offer/1057102026347.html',
      mockFetch as typeof fetch,
    );
    expect(detail.itemId).toBe('1057102026347');
    expect(detail.skus).toHaveLength(2);
    expect(detail.minPriceCny).toBe(800);
    expect(detail.maxPriceCny).toBe(3200);
    expect(detail.skus[0].isLikelyTrap).toBe(true);
    expect(detail.skus[1].isLikelyTrap).toBe(false);
    expect(detail.skus[1].priceCny).toBe(3200);
  });
});
