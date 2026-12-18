import { describe, expect, it } from 'vitest';
import {
  BrowserCaptureService,
  estimateTurnoverFromDiff,
  extractListingId,
} from './browser-capture.service';
import { OemTextParserService } from './oem-text-parser.service';

describe('BrowserCaptureService', () => {
  const service = new BrowserCaptureService(
    {} as never,
    new OemTextParserService(),
  );

  it('filters RU accessory traps, bait-low prices, and splits in-stock vs on-order', () => {
    const cleaned = service.cleanItems([
      { title: 'Стекло фары Geely Monjaro 8891807780', price: 2500, currency: 'RUB', inStock: true }, // trap
      { title: 'Фара Geely Monjaro 8891807780 оригинал (предоплата)', price: 1000, currency: 'RUB', inStock: false }, // bait-low outlier
      { title: 'Фара Geely Monjaro 8891807780 оригинал', price: 42000, currency: 'RUB', inStock: true, viewsToday: 18 },
      { title: 'Фара Geely Monjaro 8891807780 оригинал новая', price: 45000, currency: 'RUB', inStock: false, deliveryDays: 18, viewsToday: 24 },
      { title: 'Фара Geely Monjaro 8891807780 оригинал в наличии', price: 48000, currency: 'RUB', inStock: true, viewsToday: 21 },
    ]);

    expect(cleaned.trapsFiltered).toBe(1);
    expect(cleaned.outliersFiltered).toBe(1);
    expect(cleaned.itemsUsed).toBe(3);
    expect(cleaned.medianPrice).toBe(45000);
    expect(cleaned.minPrice).toBe(42000);
    expect(cleaned.listingsInStock).toBe(2);
    expect(cleaned.listingsOnOrder).toBe(1);
    expect(cleaned.avgViewsPerDay).toBe(21);
    expect(cleaned.dominantCondition).toBe('oem_new');
  });

  it('filters Chinese 1688 traps and identifies used Xianyu condition', () => {
    const cleaned = service.cleanItems([
      { title: '理想L9 雷达支架 X01-36070011', price: 35, currency: 'CNY' }, // trap bracket
      { title: '理想L9 毫米波雷达 X01-36070011 拆车原厂', price: 620, currency: 'CNY' },
      { title: '理想L9 前雷达 X01-36070011 原车拆车件', price: 680, currency: 'CNY' },
      { title: '理想L9 前毫米波雷达 X01-36070011 拆车', price: 700, currency: 'CNY' },
    ]);

    expect(cleaned.trapsFiltered).toBe(1);
    expect(cleaned.itemsUsed).toBe(3);
    expect(cleaned.medianPrice).toBe(680);
    expect(cleaned.minPrice).toBe(620);
    expect(cleaned.dominantCondition).toBe('used');
  });

  it('extracts Avito listing IDs from externalId or URL and estimates turnover from disappeared listings', () => {
    expect(
      extractListingId(
        undefined,
        'https://www.avito.ru/moskva/zapchasti_i_aksessuary/kamera_geely_monjaro_4198234567?context=H4sI',
      ),
    ).toBe('4198234567');
    expect(extractListingId('7771234567', '')).toBe('7771234567');

    const now = new Date('2026-12-18T12:00:00Z');
    const fourDaysAgo = new Date('2026-12-14T12:00:00Z');
    // 2 of 6 listings disappeared in 4 days -> avg turnover ~ 4 * (6/2) = 12 days
    const fastDiff = estimateTurnoverFromDiff(
      ['1001', '1002', '1003', '1004', '1005', '1006'],
      fourDaysAgo,
      ['1001', '1003', '1005', '1006', '1009'],
      now,
    );
    expect(fastDiff).toEqual({
      disappearedListings: 2,
      trackedDays: 4,
      estimatedDaysToSell: 12,
    });

    // 0 disappeared after 10 days -> slow-moving penalty (~30 days)
    const tenDaysAgo = new Date('2026-12-08T12:00:00Z');
    const slowDiff = estimateTurnoverFromDiff(
      ['1001', '1002', '1003'],
      tenDaysAgo,
      ['1001', '1002', '1003'],
      now,
    );
    expect(slowDiff).toEqual({
      disappearedListings: 0,
      trackedDays: 10,
      estimatedDaysToSell: 30,
    });
  });
});
