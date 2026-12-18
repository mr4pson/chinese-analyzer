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

  it('sends apikey header, filters accessory traps and bait-low prices from 1688 results', async () => {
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
            { title: '吉利星越L 前摄像头 8891807780 原厂', price: 15, moq: 1 }, // bait low fake price
            { title: '吉利星越L 前摄像头 8891807780 原厂全新', price_info: { sale_price: '380' }, moq: 1, product_url: 'https://detail.1688.com/1' },
            { title: '吉利星越L 360前摄像头 8891807780 原厂', price: 410, moq: 2, detail_url: 'https://detail.1688.com/2' },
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
    expect(quotes).toHaveLength(3);
    expect(quotes.every((q) => q.unitPriceCny >= 200)).toBe(true);
    expect(quotes[0].dataQuality).toBe('api_live');
    expect(quotes[0].url).toBe('https://detail.1688.com/1');
    expect(quotes.some((q) => q.condition === 'used')).toBe(true);
  });
});
